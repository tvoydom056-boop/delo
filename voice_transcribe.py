import argparse
import contextlib
import importlib.util
import json
import os
from pathlib import Path
import re
import sys


MAX_SECONDS = 90
SAMPLE_RATE = 16000


class VoiceFailure(Exception):
    def __init__(self, code, message):
        self.code = code
        super().__init__(message)


def complete_model(path):
    return path.is_dir() and all((path / name).is_file() for name in ['model.bin', 'config.json', 'tokenizer.json']) and any((path / name).is_file() for name in ['vocabulary.txt', 'vocabulary.json'])


def model_directory():
    configured = os.environ.get('RPG_WHISPER_MODEL')
    if configured:
        candidate = Path(configured).expanduser().resolve()
        if complete_model(candidate):
            return candidate
        raise VoiceFailure('unavailable', 'Локальная модель распознавания не найдена. Проверьте RPG_WHISPER_MODEL.')
    hub = os.environ.get('HF_HUB_CACHE') or os.environ.get('HUGGINGFACE_HUB_CACHE')
    root = Path(hub) if hub else Path(os.environ.get('HF_HOME', Path.home() / '.cache' / 'huggingface')) / 'hub'
    model = root / 'models--Systran--faster-whisper-small'
    reference = model / 'refs' / 'main'
    if reference.is_file():
        revision = reference.read_text(encoding='utf-8').strip()
        candidate = model / 'snapshots' / revision
        if re.fullmatch(r'[0-9a-f]{40}', revision) and complete_model(candidate):
            return candidate.resolve()
    snapshots = model / 'snapshots'
    for candidate in sorted(snapshots.iterdir() if snapshots.is_dir() else [], reverse=True):
        if complete_model(candidate):
            return candidate.resolve()
    raise VoiceFailure('unavailable', 'Локальная модель small не найдена в кэше. Укажите её каталог через RPG_WHISPER_MODEL.')


def dependencies():
    for name in ['faster_whisper', 'ctranslate2', 'av', 'onnxruntime', 'numpy']:
        if importlib.util.find_spec(name) is None:
            raise VoiceFailure('unavailable', 'Для локального распознавания не установлены необходимые Python-библиотеки.')
    import ctranslate2
    import onnxruntime
    from faster_whisper.utils import get_assets_path
    if 'int8' not in ctranslate2.get_supported_compute_types('cpu') or 'CPUExecutionProvider' not in onnxruntime.get_available_providers():
        raise VoiceFailure('unavailable', 'Эта среда не поддерживает локальное распознавание на CPU.')
    if not (Path(get_assets_path()) / 'silero_vad_v6.onnx').is_file():
        raise VoiceFailure('unavailable', 'Не найдена локальная модель определения речи.')


def decode_recording(filename):
    import av
    import numpy as np
    chunks, size = [], 0
    try:
        with av.open(str(filename)) as container:
            if not container.streams.audio:
                raise VoiceFailure('audio', 'В записи нет звуковой дорожки.')
            resampler = av.AudioResampler(format='flt', layout='mono', rate=SAMPLE_RATE)

            def append(frame):
                nonlocal size
                samples = frame.to_ndarray().reshape(-1)
                size += samples.size
                if size > MAX_SECONDS * SAMPLE_RATE:
                    raise VoiceFailure('duration', 'Запишите не больше 90 секунд за один раз.')
                chunks.append(samples)

            for frame in container.decode(audio=0):
                for converted in resampler.resample(frame):
                    append(converted)
            for converted in resampler.resample(None):
                append(converted)
    except VoiceFailure:
        raise
    except Exception:
        raise VoiceFailure('audio', 'Не удалось прочитать звук. Запишите голос ещё раз.') from None
    if not size:
        raise VoiceFailure('audio', 'Запись пустая. Запишите голос ещё раз.')
    return np.concatenate(chunks).astype(np.float32, copy=False), round(size / SAMPLE_RATE, 3)


def transcribe(filename, model_path):
    from faster_whisper import WhisperModel
    audio, seconds = decode_recording(filename)
    model = WhisperModel(str(model_path), device='cpu', compute_type='int8', cpu_threads=4, num_workers=1, local_files_only=True)
    segments, _ = model.transcribe(audio, language='ru', beam_size=1, temperature=0, condition_on_previous_text=False, vad_filter=True)
    text = ' '.join(segment.text.strip() for segment in segments).strip()
    if not text:
        raise VoiceFailure('empty', 'Речь не распознана. Попробуйте записать ещё раз ближе к микрофону.')
    return {'text': text, 'seconds': seconds}


def main():
    os.environ['HF_HUB_OFFLINE'] = '1'
    os.environ['TRANSFORMERS_OFFLINE'] = '1'
    os.environ['CT2_VERBOSE'] = '0'
    parser = argparse.ArgumentParser()
    parser.add_argument('--check', action='store_true')
    parser.add_argument('--audio', type=Path)
    args = parser.parse_args()
    with contextlib.redirect_stdout(sys.stderr):
        model_path = model_directory()
        dependencies()
        if args.check:
            return {'available': True, 'local': True, 'model': 'small', 'maxSeconds': MAX_SECONDS}
        if args.audio is None or not args.audio.is_file():
            raise VoiceFailure('audio', 'Запись не найдена. Попробуйте ещё раз.')
        return transcribe(args.audio, model_path)


if __name__ == '__main__':
    try:
        output = main()
        exit_code = 0
    except VoiceFailure as error:
        output = {'error': str(error), 'code': error.code}
        exit_code = 1
    except Exception:
        output = {'error': 'Не удалось запустить локальное распознавание. Проверьте Python и модель small.', 'code': 'processing'}
        exit_code = 1
    print(json.dumps(output, ensure_ascii=False))
    raise SystemExit(exit_code)

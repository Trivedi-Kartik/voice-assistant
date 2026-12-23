"""Fetch a bounded sample of TensorFlow Mini Speech Commands for local evaluation.
Dataset: Pete Warden, Speech Commands (2018), CC BY 4.0.
https://www.tensorflow.org/tutorials/audio/simple_audio
Only WAV fixtures are written. ZIP member paths are never used as output names.
"""
import concurrent.futures
import pathlib
import subprocess
import sys
import zipfile

URL = "https://storage.googleapis.com/download.tensorflow.org/data/mini_speech_commands.zip"
SIZE = 182082353
WORDS = ["yes", "no", "stop", "go", "left", "down", "up", "right"]
COUNT = 40


def fetch(start, end):
    data = subprocess.check_output([
        "curl", "-fsS", "--max-time", "75", "--retry", "2",
        "--range", f"{start}-{end-1}", URL
    ])
    if len(data) != end - start:
        raise ValueError("Unexpected archive range or size")
    return data


def main():
    root = pathlib.Path(sys.argv[1])
    root.mkdir(exist_ok=False)
    archive = root / "sample.zip"
    with archive.open("wb") as f:
        f.seek(SIZE - 3000000)
        f.write(fetch(SIZE - 3000000, SIZE))
    with zipfile.ZipFile(archive) as z:
        files = z.infolist()
    selected = {}
    holdout = "--holdout" in sys.argv
    speaker = lambda entry: entry.filename.split("/")[-1].split("_nohash_")[0]
    training = set()
    for word in WORDS:
        entries = [i for i in files if i.filename.startswith(f"mini_speech_commands/{word}/")
                   and i.filename.endswith(".wav")]
        if len(entries) != 1000:
            raise ValueError("Archive changed")
        training.update(speaker(entry) for entry in entries[:COUNT])
        selected[word] = entries
    for word, entries in selected.items():
        pool = entries[500:] if holdout else entries
        if holdout:
            pool = [entry for entry in pool if speaker(entry) not in training]
        selected[word] = pool[:COUNT+1]

    with archive.open("r+b") as f, concurrent.futures.ThreadPoolExecutor(4) as pool:
        jobs = {pool.submit(fetch, batch[0].header_offset, batch[-1].header_offset): batch
                for batch in selected.values()}
        for job in concurrent.futures.as_completed(jobs):
            f.seek(jobs[job][0].header_offset)
            f.write(job.result())

    speakers = set()
    with zipfile.ZipFile(archive) as z:
        for word, batch in selected.items():
            for n, entry in enumerate(batch[:COUNT]):
                if entry.file_size > 64000:
                    raise ValueError("Unexpected WAV size")
                data = z.read(entry)  # validates CRC
                if not data.startswith(b"RIFF"):
                    raise ValueError("Invalid WAV")
                (root / f"{word}-{n}.wav").write_bytes(data)
                speakers.add(speaker(entry))
    archive.unlink()
    print(len(WORDS)*COUNT, "clips,", len(speakers), "distinct speaker IDs")


if __name__ == "__main__":
    main()

"""Decode one local recording and find stable three- and four-card panels. No audio or files written."""
import base64
import json
import math
import sys

import cv2 as cv
import numpy as np

def send(kind, **payload):
    print(json.dumps(dict(kind=kind, **payload), separators=(',', ':')), flush=True)


def b64(data):
    return base64.b64encode(data).decode('ascii')


def jpeg(image):
    return b64(cv.imencode('.jpg', image, [cv.IMWRITE_JPEG_QUALITY, 92])[1])


def board(image):
    # Relative coordinates of the 16:9 Chinese ARAM augment board.
    # Reject shop, combat and scoreboard frames before spending time on OCR.
    h, w = image.shape[:2]
    if not 1.74 < w / h < 1.82:
        return
    small = cv.resize(image, (320, 180), interpolation=cv.INTER_NEAREST)
    area = image[round(h*426/1080):round(h*462/1080)]
    area = cv.resize(area, (1920, 36), interpolation=cv.INTER_CUBIC)
    text = cv.cvtColor(area, cv.COLOR_BGR2GRAY)
    for centers in ((408, 776, 1144, 1512), (592, 960, 1328)):
        names = np.stack([text[:, x-127:x+127] for x in centers])
        mask = names > 154
        if any(m.sum() < 90 or m.sum() > 3100 or m[:4].sum() > 100 for m in mask):
            continue
        if all(np.mean(small[43:112, round(x/6)-18:round(x/6)+18].max(axis=2) < 55) > .52 for x in centers):
            return names, mask


def export(at, duration, frame, names):
    gap = np.zeros((36, 62), np.uint8)
    line = np.hstack([piece for name in names for piece in (gap, name)][1:])
    def variant(scale):
        pixels = cv.resize(line, None, fx=scale, fy=scale, interpolation=cv.INTER_CUBIC)
        return [pixels.shape[1], pixels.shape[0], b64(255-pixels)]
    send('shot', at=at, duration=duration, image=jpeg(frame), columns=len(names), variants=[variant(1.5), variant(2 if len(names)==4 else 2.4)])


def run(path):
    video = cv.VideoCapture(path, cv.CAP_FFMPEG)
    fps = video.get(cv.CAP_PROP_FPS)
    count = video.get(cv.CAP_PROP_FRAME_COUNT)
    w, h = (int(video.get(k)) for k in (3, 4))
    webm = path.lower().endswith('.webm')
    if webm and (not math.isfinite(count) or count <= 0):
        count = 1
    if not video.isOpened() or not 1 <= fps <= 240 or not math.isfinite(count) or count <= 0:
        raise ValueError('decode')
    if not (640 <= w <= 7680 and 360 <= h <= 4320 and 1.74 < w/h < 1.82):
        send('error', message='layout')
        return
    send('start', total=round(count/fps, 2))
    step = max(1, round(fps/4))
    i = 0
    last_hint = -5
    first = last = -1
    samples = 0
    chosen = None
    while video.grab():
        idx = i
        i += 1
        if idx % step:
            continue
        ok, image = video.retrieve()
        if not ok:
            raise ValueError('frame')
        seconds = round(video.get(cv.CAP_PROP_POS_MSEC)/1000 if webm else idx/fps, 3)
        if seconds - last_hint >= 5:
            last_hint = seconds
            hud = image[round(h*.76):, round(w*.20):round(w*.53)]
            send('hud', at=seconds, image=jpeg(cv.resize(hud, (634, 259), interpolation=cv.INTER_AREA)))
        if idx % (step*4) == 0:
            send('progress', at=seconds)
        result = board(image)
        if chosen is not None:
            changed = result is not None and (len(result[1]) != len(chosen[1]) or any((a != b).sum() > 450 for a, b in zip(chosen[1], result[1])))
            if changed or seconds-last > .62:
                if samples >= 2:
                    export(first, round(last-first+step/fps, 2), chosen[2], chosen[0])
                chosen = None
                samples = 0
        if result is None:
            continue
        names, mask = result
        if chosen is None:
            first = seconds
        last = seconds
        samples += 1
        # Avoid high brightness transitions and the cursor in the title strip.
        score = int(names[:, :6].sum()+names[:, -6:].sum()) + abs(int(np.median(names))-15)*100
        if chosen is None or score < chosen[3] or samples == 2:
            chosen = (names, mask, cv.resize(image, (1280, 720), interpolation=cv.INTER_AREA), score)
    if chosen is not None and samples >= 2:
        export(first, round(last-first+step/fps, 2), chosen[2], chosen[0])
    video.release()
    if i == 0 or (not webm and i < count*.99):
        raise ValueError('truncated')
    send('done', at=round(seconds if webm else i/fps, 2), frames=i)


if __name__ == '__main__':
    try:
        run(json.loads(sys.stdin.buffer.readline()))
    except Exception:
        send('error', message='decode')
        sys.exit(1)

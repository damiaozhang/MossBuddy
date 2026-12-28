"""Local-only cropped UI fixtures for two user-supplied QA replays."""
from pathlib import Path
import cv2
import numpy as np

folder = Path('.')
out = Path('out/auto-check/frames')
out.mkdir(parents=True,exist_ok=True)
import sys
if len(sys.argv) != 3:
    raise SystemExit("Usage: python tests/offer-fixtures.py <Caitlyn.webm> <Darius.webm>")
files = tuple(Path(p).resolve(strict=True) for p in sys.argv[1:])
# Seconds from the beginning of the file, played at 1x. No audio.
segments = [(0,137.6,144.6),(1,101,106.8),(1,112.8,121.0),
            (1,404,407.7),(1,430,437.5),(1,688,691.7),(1,705,710.5),(1,916,921.5)]
i=0
for index,begin,end in segments:
    source=cv2.VideoCapture(str(folder/files[index]))
    source.set(cv2.CAP_PROP_POS_MSEC,begin*1000)
    print(index,begin,end,i)
    for k in range(round((end-begin)*10)):
        while True:
            ok,frame=source.read()
            assert ok and frame.shape==(1080,1920,3)
            if source.get(cv2.CAP_PROP_POS_MSEC)>=begin*1000+100*k-15:
                break
        # Preserve the real title bands, frame edges, and own portrait only.
        masked=np.full_like(frame,(36,24,18))
        # Keep gaps, chat, nameplates and unrelated overlays out of the fixture.
        centers=(592,960,1328)
        if all(np.mean(frame[260:660:10,x-100:x+100:12].max(axis=2)<74)>.54 for x in centers):
            for x in centers:
                masked[217:687,x-159:x+159]=frame[217:687,x-159:x+159]
        x=725 if index==0 else 600
        masked[926:1080,x-80:x+80]=frame[926:1080,x-80:x+80]
        assert cv2.imwrite(str(out/(str(i)+'.jpg')),masked,[cv2.IMWRITE_JPEG_QUALITY,96])
        i+=1
    source.release()
print('frames',i)
(out.parent/'count.txt').write_text(str(i),'ascii')

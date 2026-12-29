# Puts a folder of stills on one page: python3 tools/sheet.py out.png a.png b.png ... [--cols 3] [--width 480]
import sys
from PIL import Image
a = sys.argv[1:]; opt = {'--cols': 3, '--width': 480}
for k in list(opt):
    if k in a: i = a.index(k); opt[k] = int(a[i + 1]); del a[i:i + 2]
out, files = a[0], a[1:]; ims = [Image.open(f).convert('RGB') for f in files]; w = opt['--width']; h = round(w * ims[0].height / ims[0].width); cols = opt['--cols']; rows = -(-len(ims) // cols)
page = Image.new('RGB', (cols * w + (cols - 1) * 4, rows * h + (rows - 1) * 4))
for i, im in enumerate(ims): page.paste(im.resize((w, h), Image.LANCZOS), ((i % cols) * (w + 4), (i // cols) * (h + 4)))
page.save(out)

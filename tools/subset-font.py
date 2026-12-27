"""从 Fusion Pixel 12px (OFL) 提取界面用到的字符。用法: python3 tools/subset-font.py <fusion-pixel-12px-proportional-zh_hans.ttf>"""
import sys, glob
from fontTools import subset
chars = set(map(chr, range(32, 127)))
for f in glob.glob('src/*.js') + ['index.html']: chars |= set(open(f, encoding='utf8').read())
o = subset.Options(flavor='woff', layout_features=[]); font = subset.load_font(sys.argv[1], o)
s = subset.Subsetter(o); s.populate(text=''.join(chars)); s.subset(font); subset.save_font(font, 'src/pixel.woff', o)

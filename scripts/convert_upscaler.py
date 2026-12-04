"""Converts Real-ESRGAN realesr-general-x4v3 (BSD-3, Xintao Wang) to ONNX, mixing in the -wdn weights
(Real-ESRGAN's 'denoise strength': 1 = x4v3 only, strong denoise; 0 = wdn only, keeps texture)."""
import sys
import torch
from torch import nn
from torch.nn import functional as F

class SRVGGNetCompact(nn.Module):
    def __init__(self, num_feat=64, num_conv=32, upscale=4):
        super().__init__()
        self.upscale = upscale
        body = [nn.Conv2d(3, num_feat, 3, 1, 1), nn.PReLU(num_parameters=num_feat)]
        for _ in range(num_conv):
            body += [nn.Conv2d(num_feat, num_feat, 3, 1, 1), nn.PReLU(num_parameters=num_feat)]
        body += [nn.Conv2d(num_feat, 3 * upscale * upscale, 3, 1, 1)]
        self.body = nn.ModuleList(body)
        self.upsampler = nn.PixelShuffle(upscale)
    def forward(self, x):
        out = x
        for m in self.body:
            out = m(out)
        out = self.upsampler(out)
        return out + F.interpolate(x, scale_factor=self.upscale, mode="nearest")

strength = float(sys.argv[1]); out = sys.argv[2]
a = torch.load("/tmp/esr/realesr-general-x4v3.pth", map_location="cpu")["params"]
b = torch.load("/tmp/esr/wdn.pth", map_location="cpu")["params"]
net = SRVGGNetCompact()
net.load_state_dict({k: strength * a[k] + (1 - strength) * b[k] for k in a})
net.eval()
x = torch.rand(1, 3, 64, 64)
torch.onnx.export(net, x, out, input_names=["image"], output_names=["upscaled"], opset_version=17,
                  dynamic_axes={"image": {2: "h", 3: "w"}, "upscaled": {2: "H", 3: "W"}}, dynamo=False)
print("ok", out)

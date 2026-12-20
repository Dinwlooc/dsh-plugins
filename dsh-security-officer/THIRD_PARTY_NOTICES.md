# Third-Party Notices

## dsh-xray 0.11.0

- Upstream: https://github.com/alloevil/dsh-xray
- Author: alloevil
- License: MIT (full text in `LICENSE.upstream` and below)
- Adapted material: the capability-audit categories, source-walk limits and per-category file-hit model in `audit.js` are adapted from dsh-xray `lib/collect/audit.js`; profile package discovery follows the same profile-dependency resolution idea as `lib/collect/static.js`; runtime-health collection in `runtime.js` adapts the Cordis fiber snapshot and health classification from dsh-xray `lib/collect/runtime.js` and `lib/model.js`.
- Role in this package: read-only static capability audit of installed DSH plugins (`security_audit` tool).

MIT License

Copyright (c) 2026 alloevil

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.

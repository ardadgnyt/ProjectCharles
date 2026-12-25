# Kaspersky scan of Project Charles v1.3.2 Stable

A local scan of the [v1.3.2 Stable Windows packages](https://github.com/ardadgnyt/ProjectCharles/releases/tag/v1.3.2-stable) on 26 December 2026 returned **zero detections**.

Kaspersky 21.27.6.532 ran in report-only deep-scan mode (`avp.com SCAN /i0 /fa /iChecker=off /iSwift=off`) with databases released at `2026-12-25 19:43:00` (full). `CharlesSetup.exe` was extracted directly from `charles-setup-1.3.2.zip` (SHA-256 `0cf1de1ae51ba9de5e12669e80521b882ac0fd69bb9f5b379c88ee203793ebd5`) and verified against its bundled `CharlesSetup.exe.sha256` before scanning. The excerpts below reproduce the statistics from each scan log. Times are local to Istanbul (UTC+3).

These results apply only to the files identified by the SHA-256 checksums below. A scan cannot guarantee safety or verify the publisher. The installer is unsigned; see [`docs/SIGNING.md`](SIGNING.md).

## CharlesSetup.exe

Wrapper archive (`charles-setup-1.3.2.zip`) SHA-256

```text
0cf1de1ae51ba9de5e12669e80521b882ac0fd69bb9f5b379c88ee203793ebd5
```

Executable (`CharlesSetup.exe`) SHA-256

```text
ae66acc4f721c2b9f312be863a335a396fad25fa3396255c3b01ae18739e3fd6
```

```text
;  --- Statistics ---
; Time Start:	2026-12-26 00:33:05
; Time Finish:	2026-12-26 00:34:19
; Processed objects:	9490
; Total OK:	9490
; Total detected:	0
; Suspicions:	0
; Total skipped:	0
; Password protected:	0
; Corrupted:	0
; Errors:	0
;  ------------------
```

## charles-update-1.3.2.zip

SHA-256

```text
8151371ca43e151ac94d4cf1e2e6f856df62d5dec3eb3562f0618c6455684aea
```

```text
;  --- Statistics ---
; Time Start:	2026-12-26 00:34:20
; Time Finish:	2026-12-26 00:34:41
; Processed objects:	4129
; Total OK:	4129
; Total detected:	0
; Suspicions:	0
; Total skipped:	0
; Password protected:	0
; Corrupted:	0
; Errors:	0
;  ------------------
```

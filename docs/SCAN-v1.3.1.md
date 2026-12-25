# Kaspersky scan of Project Charles v1.3.1 Stable

A local scan of the [v1.3.1 Stable Windows packages](https://github.com/ardadgnyt/ProjectCharles/releases/tag/v1.3.1-stable) on 25 December 2026 returned **zero detections**.

Kaspersky 21.27.6.532 ran in report-only deep-scan mode (`avp.com SCAN /i0 /fa /iChecker=off /iSwift=off`) with the `2026-12-25 13:46:00` (full) database. `CharlesSetup.exe` was extracted directly from `charles-setup-1.3.1.zip` (SHA-256 `f696d48e42d11fdf36d66dcaaf2a27ffa453f28ec465f814849fc321be950bd7`) and verified against its bundled `CharlesSetup.exe.sha256` before scanning. The excerpts below reproduce the statistics from each scan log. Times are local to Istanbul (UTC+3).

These results apply only to the files identified by the SHA-256 checksums below. A scan cannot guarantee safety or verify the publisher. The installer is unsigned; see [`docs/SIGNING.md`](SIGNING.md).

## CharlesSetup.exe

Wrapper archive (`charles-setup-1.3.1.zip`) SHA-256

```text
f696d48e42d11fdf36d66dcaaf2a27ffa453f28ec465f814849fc321be950bd7
```

Executable (`CharlesSetup.exe`) SHA-256

```text
a4c637ec6960c4d2ca4098e94bb66a49ad3bc72e000cbbcb463575769405c38a
```

```text
;  --- Statistics ---
; Time Start:	2026-12-25 18:14:22
; Time Finish:	2026-12-25 18:15:10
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

## charles-update-1.3.1.zip

SHA-256

```text
bd3594c02f4ba26b0c1889a1bd6afe50f54e780afc07b012121a64f0648daff4
```

```text
;  --- Statistics ---
; Time Start:	2026-12-25 18:15:10
; Time Finish:	2026-12-25 18:15:24
; Processed objects:	4127
; Total OK:	4127
; Total detected:	0
; Suspicions:	0
; Total skipped:	0
; Password protected:	0
; Corrupted:	0
; Errors:	0
;  ------------------
```

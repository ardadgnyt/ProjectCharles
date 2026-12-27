# Kaspersky scan of Project Charles v1.3.3 Stable

A local scan of the [v1.3.3 Stable Windows packages](https://github.com/ardadgnyt/ProjectCharles/releases/tag/v1.3.3-stable) on 27 December 2026 returned **zero detections**.

Kaspersky 21.27.6.532 ran in report-only deep-scan mode (`avp.com SCAN /i0 /fa /iChecker=off /iSwift=off`) after the last successful database update at 20:33:36 local time. `CharlesSetup.exe` was extracted directly from `charles-setup-1.3.3.zip` (SHA-256 `87ffcdf8fa81810da012b685db91a74388ad8e64c7c3fbe32a6ed9b2a230e5ff`) and verified against its bundled `CharlesSetup.exe.sha256` before scanning. The excerpts below reproduce the statistics from each scan log. Times are local to Istanbul (UTC+3).

These results apply only to the files identified by the SHA-256 checksums below. A scan cannot guarantee safety or verify the publisher. The installer is unsigned; see [`docs/SIGNING.md`](SIGNING.md).

## CharlesSetup.exe

Wrapper archive (`charles-setup-1.3.3.zip`) SHA-256

```text
87ffcdf8fa81810da012b685db91a74388ad8e64c7c3fbe32a6ed9b2a230e5ff
```

Executable (`CharlesSetup.exe`) SHA-256

```text
8f8097583654efd0ad1756c5bc0d6c8a559f60829860f8cf4a1a922216bd8d53
```

```text
;  --- Statistics ---
; Time Start:	2026-12-27 22:28:11
; Time Finish:	2026-12-27 22:29:06
; Processed objects:	9511
; Total OK:	9511
; Total detected:	0
; Suspicions:	0
; Total skipped:	0
; Password protected:	0
; Corrupted:	0
; Errors:	0
;  ------------------
```

## charles-update-1.3.3.zip

SHA-256

```text
1831419253eb1503d43bdf1ad797a23c70b02fc7e341dbfcd2476fc2f6bdd10e
```

```text
;  --- Statistics ---
; Time Start:	2026-12-27 22:26:26
; Time Finish:	2026-12-27 22:26:45
; Processed objects:	4183
; Total OK:	4183
; Total detected:	0
; Suspicions:	0
; Total skipped:	0
; Password protected:	0
; Corrupted:	0
; Errors:	0
;  ------------------
```

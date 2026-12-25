# Kaspersky scan of Project Charles v1.3.2 Stable

A local scan of the [v1.3.2 Stable Windows packages](https://github.com/ardadgnyt/ProjectCharles/releases/tag/v1.3.2-stable) on 26 December 2026 returned **zero detections**.

Kaspersky 21.27.6.532 ran in report-only deep-scan mode (`avp.com SCAN /i0 /fa /iChecker=off /iSwift=off`) with databases updated at `2026-12-25 23:48:08`. `CharlesSetup.exe` was extracted directly from `charles-setup-1.3.2.zip` (SHA-256 `3b49f78c13e79e9ef5b9be37ef354628111f2f271e44a2c9334ae037088cca62`) and verified against its bundled `CharlesSetup.exe.sha256` before scanning. The excerpts below reproduce the statistics from each scan log. Times are local to Istanbul (UTC+3).

These results apply only to the files identified by the SHA-256 checksums below. A scan cannot guarantee safety or verify the publisher. The installer is unsigned; see [`docs/SIGNING.md`](SIGNING.md).

## CharlesSetup.exe

Wrapper archive (`charles-setup-1.3.2.zip`) SHA-256

```text
3b49f78c13e79e9ef5b9be37ef354628111f2f271e44a2c9334ae037088cca62
```

Executable (`CharlesSetup.exe`) SHA-256

```text
371f3de45873daeb48d5dec92ffb71cad5be79d9c068d1a10dd228751a62b8c7
```

```text
;  --- Statistics ---
; Time Start:	2026-12-26 00:06:32
; Time Finish:	2026-12-26 00:07:37
; Processed objects:	9489
; Total OK:	9489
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
68bc046bc722df3b8a9e26a495db0c106894405dcf079373e41135079274395e
```

```text
;  --- Statistics ---
; Time Start:	2026-12-26 00:07:38
; Time Finish:	2026-12-26 00:07:58
; Processed objects:	4128
; Total OK:	4128
; Total detected:	0
; Suspicions:	0
; Total skipped:	0
; Password protected:	0
; Corrupted:	0
; Errors:	0
;  ------------------
```

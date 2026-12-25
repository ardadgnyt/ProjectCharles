# Kaspersky scan of Project Charles v1.3.1 Stable

A local scan of the [v1.3.1 Stable Windows packages](https://github.com/ardadgnyt/ProjectCharles/releases/tag/v1.3.1-stable) on 25 December 2026 returned **zero detections**.

Kaspersky 21.27.6.532 ran in report-only deep-scan mode (`avp.com SCAN /i0 /fa /iChecker=off /iSwift=off`) with the `2026-12-25 13:46:00` (full) database. `CharlesSetup.exe` was extracted directly from `charles-setup-1.3.1.zip` (SHA-256 `b3ad91dd56d12f6631c02a5bd84a3cbd1ec914127e776cf569d242d765183c65`) and verified against its bundled `CharlesSetup.exe.sha256` before scanning. The excerpts below reproduce the statistics from each scan log. Times are local to Istanbul (UTC+3).

These results apply only to the files identified by the SHA-256 checksums below. A scan cannot guarantee safety or verify the publisher. The installer is unsigned; see [`docs/SIGNING.md`](SIGNING.md).

## CharlesSetup.exe

Wrapper archive (`charles-setup-1.3.1.zip`) SHA-256

```text
b3ad91dd56d12f6631c02a5bd84a3cbd1ec914127e776cf569d242d765183c65
```

Executable (`CharlesSetup.exe`) SHA-256

```text
42795a4fc8abf3b0e012b021ea7b50eaf1325a3e8affbc48bc255c0e5cbd62c2
```

```text
;  --- Statistics ---
; Time Start:	2026-12-25 19:17:57
; Time Finish:	2026-12-25 19:18:42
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
f672cad913088f9bddb5660e63aace09933a521af4f51783f7175a92887d8c48
```

```text
;  --- Statistics ---
; Time Start:	2026-12-25 19:18:43
; Time Finish:	2026-12-25 19:18:57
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

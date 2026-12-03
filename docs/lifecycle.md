# App lifecycle: reload, copies, autosave, logging

> Which copy is running, what survives a restart, and how a session is diagnosed.

> Split out of `CLAUDE.md`, which is the starting point and links here.
>
> **This is not a changelog, and it must not become one.** Keep only what is
> TRUE NOW and can be broken by accident: an invariant, a constraint the
> platform imposes, a trap. When behaviour changes, REPLACE the old text —
> never append the new alongside it. Delete anything that has stopped being
> load-bearing.
>
> The *why* — what was tried, what was measured, what was rejected — belongs
> in `ideas.csv`, one row per feature. Link to the row instead of retelling
> it here. Present tense about how it behaves, not past tense about how it
> got here.

- **Ctrl+R reloads the CODE, so everything else has to be written down (row
  157).** It spawns a standalone process, so `session_state()` records every
  tab that has a file, the page each is on, its zoom and spot (`view`), which
  was active, and the window's view state; `--restore` hands the child a temp JSON file, which is **consumed**
  — read once and deleted whatever happens — so a stale session cannot come
  back twice. Neither an unreadable state nor a file deleted since is fatal: a
  poor reload beats a crash on startup. The divider position must be applied
  from a **LOW-priority idle**, because `_init_pane_position` is a realize-time
  idle applying the default 62% split and silently overwrites anything set
  before it. A tab with no file (an untitled blank) is dropped — there is
  nothing on disk to name — and multiple windows are out of scope: Ctrl+R
  replaces the window it was pressed in. It asks about **every dirty tab**, one
  at a time, bringing each to the front first: a reload replaces the whole
  window, so a tab you never looked at would lose its edits unmentioned, and a
  single "save all?" cannot offer "discard this one, keep that one".
  Cancelling any of them abandons the reload.
  A PDF tab's `view` is `PDFCanvas.view_anchor()`: the zoom and the page point
  at the canvas CENTRE (the new canvas is not its final size yet), or None when
  fitted. It is applied at the first draw (`_pending_view`), AFTER the fit that
  a fresh page gets there — set any earlier and the fit erases it. A text tab's
  is the sheet's `_view_state()`, applied by `_restore_sheet_view`: the tab
  is found by its FILE when the attempt runs (retried until its sheet
  exists), from a short default-priority TIMER — a LOW-priority idle starves
  while anything else keeps the loop busy, and the restore silently never
  ran. Restoring moves through `canvas.go_to_page`, never the history.
- Single-instance app (`Gio.Application`, `HANDLES_COMMAND_LINE`): a second
  launch forwards its argv to the primary, which opens the file as a tab in the
  last-used window (`_open_target`/`open_file_in_tab`). For manual testing
  always launch standalone: `SIDEMARK_STANDALONE=1 /usr/bin/python3
  sidemark.py [FILE]` (the env var sets `NON_UNIQUE` so it bypasses the running
  instance — Ctrl+R reload uses the same trick to re-read the code).

- **`--tmp` is a scratch document that closes without a word** — `--tmp` for a
  blank page, `--tmp --new-text` for paper. It is a MODIFIER on `--new`, not a
  third kind of document, and a named path beats it (a file you named is a file
  you care about). `_asks_to_save()` is the ONE predicate behind the tab close,
  the window close and the autosave skip — a throwaway leaves no recovery
  snapshot either, or the next launch nags about a page you threw away.
  `_new_blank_document` is the one place a launch flag makes a blank document,
  so the mark lands on the session the ☰ actions just created.

- **`sidemark --version` answers "WHICH copy is running?"** (row 188), and
  that is what it is for: two installs and a PATH is why edits appear not to
  land — an AUR `sidemark-git` in `/usr` and `install.sh`'s in `~/.local`,
  with `/usr/bin` first. It prints the running FILE, its date, the commit,
  how many files changed since it, and every other `sidemark` on PATH with an
  arrow at the winner. An installed copy has no `.git`, so `install.sh` and
  both PKGBUILDs stamp a `build.json` — the only moment the source's
  dirtiness is still knowable. A **pre-GTK fast path** like `--help`, because
  the question matters most when the app will not start.

- **`sidemark --mcp` is a client of the RUNNING app, never a second one**
  (row 216). A pre-GTK fast path speaks MCP on stdio and forwards each tool
  call over D-Bus to `McpBridge`, which `mcp_export` serves on the app's own
  connection from `do_dbus_register`, so the tools see unsaved notes and an
  edit goes through undo and autosave. It finds the app by a **rendezvous
  file** (`mcp_rendezvous_path`: unique bus name, object path, pid), not by
  the well-known name: a Ctrl+R reload runs NON_UNIQUE and owns none. The
  newest process writes the file; a process removes it on exit only if the
  pid is its own. Edits are refused unless Settings → "Let assistants edit"
  (`mcp_allow_edits`) is on. There is ONE write tool, `annotate_page`: a
  page's notes, callouts, highlights and drawings are one call and **one
  `("group", …)` entry on the undo timeline** — an edit that only reaches
  the canvas's own stack is one Ctrl+Z cannot find. **An edit never moves
  the user's view**: no tab switch, no page turn; ink animates only on the
  page already on screen. And because window state is PROXIED to the
  active tab (`_session_prop`), an edit to a background tab must not go
  through the window's bookkeeping — `canvas.on_change`, `_mark_dirty`,
  `w._undo_timeline` all land on the FRONT tab; `McpBridge._touch` and
  `_record` write to the session itself. Places on a page are POINTS from
  its top left in both modes; a text page counts in the A4 pages it
  exports as (`TextPageView.export_pages`). A phrase's occurrences are
  counted in ONE place, `McpBridge._pdf_hits` (`PageText.find`, not
  `search_for`, which splits small capitals into fragments): locate_text's
  `occurrence` numbers are what highlights and callouts take, so a tool that
  searches some other way breaks that agreement.
- **Ask Claude (row 219) is `claude -p` in the user's FOLDER, read-only.**
  The answer's context is that folder's CLAUDE.md, which is the whole point:
  a session there knows the person. One conversation per document
  (`--resume`, session id in `DocumentSession._ask`); the prompt goes on
  STDIN, and every list flag gets one comma-joined argument, so a variadic
  flag cannot swallow the prompt. Sidemark's MCP server is passed with
  `--mcp-config` (registered per project, it would not exist in that
  folder). The session never writes FILES (Edit/Write/Bash denied); it may
  annotate the document, since annotate_page has its own gate ("Let
  assistants edit"), search and fetch the web, and read the Zotero storage
  of the open papers (`--add-dir`). `open_document` opens a paper in a tab
  BEHIND the reader's and switches back — a tool may add tabs, never move
  the view. It PROPOSES rewrites of the CLAUDE.md sections
  between `<!-- sidemark:person -->` / `<!-- sidemark:reading -->` markers
  and Sidemark applies exactly those (`replace_context_section`), shown in
  the panel with an undo. Test it with a fake `claude` (`SIDEMARK_CLAUDE`),
  never the real one. **The conversation is per document and survives a
  reload**: `ask_store_path` (XDG_STATE_HOME, resolved at call time — the
  test harness does not isolate it, so a test must point it elsewhere)
  keeps the session id, transcript and open/closed state;
  `_ask_restore` runs from both open paths (`_open_pdf`, `_open_markdown`).
- **What an assistant made is tagged** (row 218): notes between
  `<!-- by:assistant -->` … `<!-- /by:assistant -->` (hidden like every
  marker, tinted in the editor, stripped by `_strip_markers` so a callout
  never shows them), ink with `"by": "assistant"` — the PDF annotation's
  author (`/T`, `ASSISTANT_INK_AUTHOR`), the sheet's sidecar key.
  `remove_assistant_marks` is the one remover (the ☰ verb and `replace`). **Test
  it on a private `dbus-daemon`**, never `Gio.TestDBus`: GTK has already
  opened the session-bus singleton, so the app would sit on the user's real
  bus while the client looks on the test one.

- **A COPY of the app is a different app.** `_copy_key()` is the one answer to
  "is this the installed script or a checkout?" — `""` for an installed path,
  else a hash of the source path (`SIDEMARK_INSTANCE=<name>` forces one). It
  suffixes both the GApplication id AND `settings.json`, so smoke-testing a
  checkout can neither join the running instance nor rewrite the button table,
  pen width or font size of the app you actually work in. Recent files
  (`recent.json`) stay shared on purpose — a copy is a different app, not a
  different person. Answer that question in one place or the two drift.

- **Autosave snapshots only what CHANGED, and the default is the expensive
  answer (row 170).** Re-serialising the document costs ~500 ms on a long PDF
  — most of it re-creating every ink annotation, not the save itself — and it
  runs on the main loop, which the user sees as a UI that freezes for half a
  second and then catches up in a burst. Notes live in the `.md` sidecar and
  cannot change the PDF, so `_mark_dirty(pdf=False)` (the notes buffer, and
  ONLY the notes buffer) leaves `_pdf_dirty` alone and the tick skips
  `save_copy`. **The opt-out is opt-IN on purpose**: a snapshot is a
  data-safety feature, so a caller nobody has audited must cost a needless
  write, never a lost recovery. The snapshot is still written when there is
  none, because recovery reads `doc.pdf` and notes must never be half a pair.
- **Writing ink touches only the pages whose ink changed (row 193).**
  `_write_ink_annotations` compares each page's strokes against a record of
  what its annotations hold, keyed by page xref: equal is skipped, a grown
  page gets only the new strokes appended, anything else is rewritten. A full
  rewrite was seconds on a long inked PDF AND a leak — deleted annotations
  stay in the document until a garbage-collecting save, so every tick grew
  memory and the snapshot by the whole document's ink. Two things hold it up:
  the record is a **deep, frozen copy** (`_frozen_stroke`), because strokes
  are edited in place and a shared list would change with them and hide the
  edit; and it must read **exactly the fields the writer writes** — add a
  field to the annotation and not to `_frozen_stroke`, and a change to only
  that field never reaches the file. Anything that replaces `self.document`
  must either re-seed (`_note_ink_in_document`, as load and save do) or leave
  the record to be dropped by the identity check.

- **PyMuPDF 1.27.2.3 calls a debug benchmark on every `Annot.update()`**
  (`update_timing_test`, counting to 30,000 in pure Python, result discarded):
  144 ms of the 420 ms it takes to write one lecture's ink.
  `_defuse_pymupdf_timing_test()` replaces it at import. Verified to leave the
  written PDF byte-identical apart from the trailer's random `/ID`, which
  differs between any two saves anyway.
- Logging: `logger` writes a per-session file under `~/.cache/sidemark/logs/`,
  auto-deleted on clean exit, **kept when anything logged at WARNING or above**
  and pruned to `LOG_KEEP`. Warning, not error, is deliberate: every warning
  site here is something having gone wrong, and the diagnostics that matter
  most — a GTK critical, a stalled loop, a slow render pass — all belong to a
  session that then exits perfectly cleanly, so an error-only rule deleted the
  log of exactly the run worth reading.
  - **F12 is a capture for a bug report (row 198)**: `capture_diagnostics`
    writes JSON to `CAPTURE_DIR` (`~/.cache/sidemark/captures/`, pruned to
    `CAPTURE_KEEP`), keeps the session log (`_keep_log`), and copies one line
    naming both. A KEY, not a button, because it is pressed with the pointer
    still on the problem; `PDFCanvas.debug_snapshot` records the view and the
    link preview with every line of its target page, so a capture can replay
    `link_preview_clip` without the PDF. A new feature whose bugs are hard to
    describe in words should add its state to the snapshot.
  - **A FREEZE is a blocked main loop, and only a thread outside it can see one
    (row 169).** The symptom users report is typing that stops appearing and
    then lands all at once: nothing is lost, the events were QUEUED while the
    loop was busy, so nothing inside the app notices anything wrong.
    `_watchdog` is a daemon thread watching a `STALL_BEAT_MS` heartbeat; once
    the loop is `STALL_WARN_MS` late it samples the MAIN thread's Python stack
    (`sys._current_frames()`) until it returns, and reports the busiest frames.
    Naming the frame is the whole point — "stalled 400 ms" is the symptom the
    user could already see. Reports are rate-limited (`STALL_REPEAT_S`), since
    the shape to expect is work repeating on every keystroke, and the thread
    never touches GTK. `SIDEMARK_NO_WATCHDOG=1` switches it off. Do not start
    it in the suite: `_loop_beat` frozen at the end of one test's loop makes
    every later moment look like a hang, and a stray warning breaks any test
    counting `assertLogs` records — test the pieces instead.
  - **`perf:` lines measure reading (row 225).** `RenderTrace` turns the
    PDF canvas's frames into one line per zoom/pan/flip burst (with the idle
    time before it and `stall`, the worst heartbeat lateness during it —
    `_take_loop_late`, so a pause of yours is not counted as a freeze), one
    per whole-page render (trigger `settle` after a zoom, `draw` after a
    flip, `strip` for continuous scroll's neighbours) and one per tile fill,
    each tagged with the file name. It reads
    interactions off the FRAMES, not the handlers, so keep the canvas's draw
    func as `_traced_draw`; a draw func set straight to `_draw` silently ends
    the measurement. Text pages are not traced: they have no MuPDF render.
  - **A GTK abort writes NOTHING by itself, so two hooks make it readable (row
    169).** `g_error` kills the process from C: no exception, no
    `sys.excepthook`, and a log that just stops mid-session — which is all the
    2026-08-14 crash left behind, and why `coredumpctl` was the only thing that
    could answer it. `faulthandler` (pointed at the log's own stream) writes
    the PYTHON frames at SIGABRT/SIGSEGV, which is what names the handler;
    `_glib_log_writer` copies GTK's message in beside them, with a stack and an
    immediate flush. Four platform facts hold it up, all measured, and each is
    the opposite of the obvious guess:
    - **`g_log_set_handler` cannot see them** — modern GTK logs through the
      STRUCTURED API, so `g_log_set_writer_func` is the only hook that catches
      both paths.
    - **The writer cannot suppress a crash**: glib aborts in the caller ABOVE
      it whatever it returns. It is purely additive, and delegates to
      `g_log_writer_default` so stderr and the journal are unchanged.
    - **`FLAG_FATAL` is not set on the way in** — fatality is decided after the
      writer returns, so an always-fatal critical arrives as a plain level 8.
      `_glib_log_kind` classifies on `LEVEL_ERROR`, and gives a critical a
      stack too.
    - **`g_log_set_writer_func` may be called ONCE per process**; the second
      call is itself a `g_error`, so `_install_glib_log_bridge` is guarded — an
      unguarded re-install aborts the app with exactly the crash the hook
      exists to explain.
    PyGObject hands the writer the raw `GLogField` array, so values are
    gpointers read with `ctypes` (`_glib_log_fields`); the structured path also
    carries `CODE_FILE`/`LINE`/`FUNC`, naming the GTK source line that gave up.
  - **The row 166 crash is FIXED, and it was never the previews'** — it is
    `get_iter_at_location` itself. Hand GTK a y BELOW a line's text and its hit
    test answers "the end of that line", computed as the line's RAW byte count
    but converted as a VISIBLE line index: on a line carrying invisible
    characters the index overshoots by exactly the hidden bytes and
    `gtk_text_iter_set_visible_line_index` calls `g_error` — the process is
    gone where it stands, no exception, which is why the log simply stopped.
    **In this buffer nearly every line has hidden characters**, so a hover was
    enough. `MarkdownNotesView.iter_at_buffer_xy` clamps the y into the band
    the paragraph's display ROWS occupy first, and **every pointer→iter hit
    test in the notes view and the sheet goes through it — a bare
    `get_iter_at_location` on this buffer is a bug.** Two traps: the band must
    not be measured from the end-of-line iter (it sits on the newline and
    reports a 0×0 rect, which rejects clicks that are plainly on the text), and
    the regression test runs in a SUBPROCESS, because a regression there does
    not fail an assertion, it takes the interpreter with it.

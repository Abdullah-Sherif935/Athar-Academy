# ATHAR ACADEMY — CUSTOM VIDEO PLAYER REPORT (v1)
## Free YouTube-Based Branded Learning Player

**Date:** 2026-11-29  
**Production URL:** `https://athar-academy-peach.vercel.app`  
**GitHub Repository:** `https://github.com/Abdullah-Sherif935/Athar-Academy` (`main`)  
**Supabase Project Ref:** `jyhiasoyvheismhrtbap`

---

## 1. Zero Additional Video Hosting Cost Confirmation

- **Additional Video Hosting / CDN Cost:** **\$0.00 / month**
- **Paid Services Added:** **None** (no Cloudflare Stream, no Vimeo paid plans, no paid video CDN).
- **Architecture:** Reuses existing YouTube video URLs, existing `lessons.video_url` / `lessons.video_source_id` database columns, existing `rpc_upsert_lesson_progress` persistence RPC, and the **official YouTube IFrame Player API** (`https://www.youtube.com/iframe_api` + `https://www.youtube-nocookie.com`).

---

## 2. Design & Implementation

### Files Created & Modified
- **`src/utils/youtubeIframeApi.ts` (New):** Singleton loader for the official YouTube IFrame Player API (`loadYouTubeIframeApi()`). Loads `https://www.youtube.com/iframe_api` at most once per page session, chains any existing `window.onYouTubeIframeAPIReady`, supports timeout & retry, and provides strict TypeScript types (`YTPlayerInstance`, `YTPlayerOptions`, `YT_PLAYER_STATE`).
- **`src/features/student/components/AtharVideoPlayer.tsx` (New):** Reusable branded learning player component.
- **`src/features/student/components/athar-video-player.css` (New):** ATHAR ACADEMY branded styling using Deep Navy `#142B4A`, Brand Blue `#2563EB`, and Brand Teal `#16B8A6`, responsive 16:9 video stage, consistent Light/Dark theme appearance, and Arabic RTL / English LTR layout support.
- **`src/features/student/pages/LessonClassroomPage.tsx` (Modified):** Replaced raw iframe wrapper with `<AtharVideoPlayer />`, preserving lesson access authorization, Admin hidden-video enforcement (`currentLesson.isVideoHiddenByAdmin` completely prevents player initialization), sequential unlocking, private PDF signed URL downloads, and lesson notes.
- **`src/features/student/context/StudentDemoContext.tsx` (Modified):** Guarded `savePlaybackPosition()` against post-logout unmount calls by checking active Supabase session before invoking `rpc_upsert_lesson_progress` (eliminating a 401 console error caught during live sign-out testing).

### YouTube Compliance & Design Boundaries
- The 16:9 YouTube iframe runs with `controls: 1`, `rel: 0`, `playsinline: 1`, `enablejsapi: 1`, `fs: 1`, and `origin: window.location.origin`.
- **No YouTube UI elements, branding, attribution, native controls, or ads are covered, hidden, or altered.**
- ATHAR ACADEMY's branded header bar sits strictly **above** the 16:9 iframe, and the custom learning controls bar sits strictly **below** the 16:9 iframe.

---

## 3. Supported Controls & Honest Limitations

### Supported Controls (Official YouTube IFrame Player API)
- **Play / Pause** (`playVideo()` / `pauseVideo()`, respects user-initiated playback and autoplay rules)
- **Timeline Scrubber & ±10s Seek** (`seekTo(seconds, true)` + live `MM:SS / MM:SS` readout)
- **Volume Slider & Mute / Unmute Toggle** (`setVolume()`, `mute()`, `unMute()`)
- **Playback Speed Selection** (populated dynamically from `getAvailablePlaybackRates()`, applied via `setPlaybackRate()`)
- **Fullscreen** (Fullscreen API on player container with graceful fallback)
- **Keyboard Accessibility** (`Space` / `K` play/pause, `ArrowLeft` / `ArrowRight` seek ±10s, `M` mute, `F` fullscreen when container is focused)
- **Loading & Error States** (loading spinner + bilingual YouTube error mapping for codes `2`, `5`, `100`, `101`/`150` + Retry button)

### Honest Limitations
- YouTube's native branding, attribution, native controls, and ads remain visible as required by YouTube Terms of Service.
- Mobile iOS/Safari fullscreen and volume sliders are subject to OS-level browser media restrictions (native YouTube controls inside the iframe remain available as fallback).
- Videos whose owners disable embedding on YouTube (error `101`/`150`) cannot play embedded and display a clear bilingual error notice.

---

## 4. Live Production Playback, Controls & Persistence Evidence

Tested live on `https://athar-academy-peach.vercel.app` using QA Student (`student.workflow03.qa@atharacademy.org`) on `ATH-5C93E` Lesson 1 (`1ebe69b5-9949-41e9-ae96-a753deed3001`):

| Verification Check | Status | Live Production Evidence |
|---|---|---|
| **QA Lesson 1 (`https://youtu.be/JIJzwHWo-88`)** | **PASS** | Unobstructed 16:9 iframe (`605.86 × 340.78px`, `enablejsapi=1`, `controls=1`, `start=150`). Clicked ATHAR `Play` → switched to `Pause`, elapsed time advanced `2:30` (`150s`) → `2:37` (`157s`), audio active (`Volume 35`, Mute/Unmute toggled cleanly). |
| **Seek (`+10s`), Speed (`1.25x`), Fullscreen** | **PASS** | Clicked `+10s` at `168s` (`2:48`) → jumped to `182s` (`3:02`). Selected `1.25x` (`select.value = "1.25"`). Fullscreen button enabled (`document.fullscreenEnabled === true`). |
| **Auto-Persistence on Pause & Reload** | **PASS** | Clicked `Pause` at `3:10` (`190s`) → `POST /rest/v1/rpc/rpc_upsert_lesson_progress` returned HTTP `200` (`p_playback_seconds: 190`), header badge updated to `Saved at 3:10`. After full reload: restored `start=190` / `3:10`, `Completed ✓`, and personal note `"Verified strict mode interfaces and saved QA note."` intact. |
| **Second Public Video (`https://www.youtube.com/watch?v=M7lc1UVf-VE`)** | **PASS** | Published instantly via Lead Instructor → `AtharVideoPlayer` loaded `M7lc1UVf-VE` (`22:24` duration), clicked `Play` → elapsed time advanced `3:10` (`190s`) → `3:12` (`192s`), `Pause` persisted (`200`). Restored original QA URL `https://youtu.be/JIJzwHWo-88` cleanly (`200`). |
| **Admin-Hidden Video Protection** | **PASS** | `LessonClassroomPage.tsx` still gates `<AtharVideoPlayer />` behind `!currentLesson.isVideoHiddenByAdmin` (verified live in Workflow 04: `0` iframes rendered when hidden). |
| **Sign-out Unmount 401 Caught & Fixed** | **FIXED** | Live test caught a post-logout `401` when unmount flushed position after `signOut()`. Fixed in `StudentDemoContext.tsx` by checking active Supabase session before calling `rpc_upsert_lesson_progress`, and ensured initial `"Saved at MM:SS"` badge displays on hydration. |

---

## 5. Mobile (`375px`) & Localization (Arabic RTL / English LTR) Results

| Viewport & Locale | `scrollWidth / innerWidth` | Controls Clipping | Labels Verified | Status |
|---|---|---|---|---|
| **Mobile `375x812` — English (`dir="ltr"`)** | `375 / 375` (`0px` overflow) | All 8 controls `clippedLeft/Right/InPlayer: false` | `ATHAR PLAYER`, `Play`, `-10s`, `+10s`, `Mute`, `1x`, `Fullscreen` | **PASS** |
| **Mobile `375x812` — Arabic (`dir="rtl"`)** | `375 / 375` (`0px` overflow) | All 8 controls `clippedLeft/Right/InPlayer: false` | `محفوظ عند 3:10`, `تشغيل`, `رجوع 10 ثوانٍ`, `تقديم 10 ثوانٍ`, `كتم الصوت`, `سرعة التشغيل`, `ملء الشاشة` | **PASS** |

---

## 6. Deployment Details

- **Static Verification:** `npm.cmd run typecheck` (`0` errors), `npm.cmd run lint` (`0` errors), `npm.cmd run build` (`0` errors).
- **GitHub Commits (`main`):** `94a1722` (ATHAR Custom Video Player implementation — Vercel `dpl_PcTDxBd7qUH8AahUhk5y2YHUaiTe` `READY`) + final polish & report commit.
- **Production URL:** `https://athar-academy-peach.vercel.app`

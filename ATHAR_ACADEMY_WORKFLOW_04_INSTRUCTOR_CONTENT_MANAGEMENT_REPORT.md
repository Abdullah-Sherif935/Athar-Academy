# ATHAR ACADEMY — WORKFLOW 04 REPORT
## Instructor Content Management, Instant Publishing & Admin Moderation

**Date:** 2026-11-28  
**Production URL:** `https://athar-academy-peach.vercel.app`  
**GitHub Repository:** `https://github.com/Abdullah-Sherif935/Athar-Academy` (`main`)  
**Supabase Project Ref:** `jyhiasoyvheismhrtbap`

---

## 1. Existing Behavior & Changes Implemented

### Previous Behavior
- Editing an already-published lesson routed changes into a local `pendingRevision` draft or `pending_approval` queue instead of publishing immediately to Supabase.
- No server-side Admin notification or content-change audit trail was created when instructors modified published lessons, videos, or resources.
- No Admin Content Moderation Center existed for inspecting previous vs. new video URLs or hiding a specific video, lesson, or resource without unpublishing the entire course.

### Changes Implemented (`653473f`, `2481a71`)
- **Database Migrations:**
  - `supabase/migrations/0015_workflow04_content_moderation_and_instant_publishing.sql` (applied & verified)
  - `supabase/migrations/0016_notifications_kind_check_moderation.sql` (applied & verified)
- **Services & Types:**
  - `src/services/contentModerationService.ts` (new): wrappers for `rpc_instructor_publish_lesson_change`, `rpc_instructor_log_content_change`, `rpc_admin_moderate_content`, and `fetchContentModerationEvents()`.
  - `src/data/mock/admin/types.ts` & `src/services/lmsService.ts`: hydrated `isHiddenByAdmin`, `isVideoHiddenByAdmin`, `adminModerationStatus`, and `adminModerationReason`.
- **Instructor Portal:**
  - `src/features/instructor/pages/LessonBuilderPage.tsx`: instant publishing on published courses (`Save & Publish Immediately`), **Remove Video** button, server-side resource change logging (`resource_added` / `resource_removed`), Admin moderation reason banner, and `Submit Correction for Admin Review` workflow when content is Admin-moderated.
- **Admin Portal:**
  - `src/features/admin/pages/AdminModerationPage.tsx` (new, `/admin/moderation`): full Content Moderation Center with filters (course, actor, action type, moderation status), Previous vs. New URL comparison, inline YouTube preview, and mandatory-reason actions (`Mark Reviewed`, `Hide Video`, `Hide Lesson`, `Request Correction`, `Restore Content`).
  - `src/features/admin/pages/AdminNotificationsPage.tsx` & `AdminSidebar.tsx` & `AppRouter.tsx`: wired live server-side Admin notifications inbox with direct **Review** links to `/admin/moderation`.
- **Student Portal:**
  - `src/features/student/pages/LessonClassroomPage.tsx`: enforces `isHiddenByAdmin` (lessons & resources) and `isVideoHiddenByAdmin` (hides YouTube iframe and displays `"Video Temporarily Hidden During Review"` while keeping lesson text, unhidden PDFs, notes, and other lessons accessible).

---

## 2. Initial Course Approval vs. Post-Publication Editing Rules

- **Initial Course Approval (Preserved):** Unapproved courses remain `draft` / `pending_approval` and never appear publicly until Super Admin approves and explicitly publishes the course.
- **Post-Publication Content Management (Active):** Once `courses.status = 'published'`, assigned authorized instructors can edit lessons, change/replace/remove YouTube URLs, manage resources, and manage modules with **immediate live publication** to enrolled students — no approval wait. Every saved change triggers a server-side Super Admin notification and an immutable audit record.
- **Admin-Moderated Content:** If Super Admin hides a lesson/video or requests a correction, the instructor can edit and submit a correction (`correction_submitted`), but **cannot restore** the content — only Super Admin can restore it via `rpc_admin_moderate_content('restore_content', ...)`.

---

## 3. Instructor Permission Matrix

| Capability | Assigned Instructor | Unassigned Instructor | Student | Super Admin |
|---|---|---|---|---|
| Publish routine lesson/video/resource edits in published course | **ALLOWED** | **DENIED (RLS/RPC)** | **DENIED** | **ALLOWED** |
| Modify course ownership / Lead Instructor / platform settings | **DENIED** | **DENIED** | **DENIED** | **ALLOWED** |
| View `content_moderation_events` for course | **ALLOWED (own courses)** | **DENIED** | **DENIED (`0` rows)** | **ALLOWED (all)** |
| Hide / restore content (`rpc_admin_moderate_content`) | **DENIED** | **DENIED** | **DENIED** | **ALLOWED** |
| Modify `is_hidden_by_admin` / `is_video_hidden_by_admin` directly | **DENIED (Trigger)** | **DENIED** | **DENIED** | **ALLOWED** |
| Forge notifications via direct `INSERT` into `notifications` | **DENIED (RLS)** | **DENIED** | **DENIED** | **Server-side only** |

---

## 4. Admin Notification Implementation

- Implemented server-side via `private.notify_super_admins(...)` and `private.notify_course_instructors(...)` inside `SECURITY DEFINER` RPCs (never trusting client role claims).
- Verified live notification delivered to Super Admin (`309b3014-ed16-4402-b69e-c3aacf90652e`) on `/admin/notifications`:
  - **Title:** `Video Updated in Published Course: ATH-5C93E`
  - **Body:** `Instructor Dr. Ahmed Al-Sharif updated video on lesson "TypeScript Strict Mode & Interfaces" (Professional TypeScript Web Interfaces). Previous: https://youtu.be/JIJzwHWo-88 -> New: https://www.youtube.com/watch?v=M7lc1UVf-VE`
  - **Direct Link:** `/admin/moderation`

---

## 5. Moderation Interface & Actions

- Verified live at `https://athar-academy-peach.vercel.app/admin/moderation`:
  - Filters by course, actor, action type, and moderation status (`Published — Awaiting Review`, `Reviewed`, `Hidden by Admin`, `Correction Requested`, `Correction Submitted`, `Restored by Admin`).
  - Side-by-side Previous vs. New Video URL comparison + inline YouTube preview.
  - Mandatory moderation reason enforced both in UI modal and server-side inside `rpc_admin_moderate_content`.

---

## 6. Database Migrations & RLS Policies

- **Migration `0015` (`0015_workflow04_content_moderation_and_instant_publishing.sql`):** **PASS** (applied & verified: `content_moderation_events`, moderation columns on `lessons` & `lesson_resources`, hardened `lessons_select` & `lesson_resources_select` RLS, `trg_guard_lesson_admin_moderation` & `trg_guard_resource_admin_moderation` triggers with transaction-local `set_config('app.moderation_rpc', 'on', true)`, and 3 `SECURITY DEFINER` RPCs with `search_path = public` and `anon`/`PUBLIC` revoked).
- **Migration `0016` (`0016_notifications_kind_check_moderation.sql`):** **PASS** (applied & verified: extended `notifications_kind_check` to include `content_change` and `moderation`).

### Direct RLS, Trigger & RPC Security Tests (Live Production)
| Test | Status | Result |
|---|---|---|
| Student reading `content_moderation_events` | **PASS** | `0` rows returned |
| Student calling `rpc_instructor_publish_lesson_change` | **PASS** | Blocked |
| Student calling `rpc_admin_moderate_content` | **PASS** | Blocked |
| Instructor calling `rpc_admin_moderate_content('restore_content')` | **PASS** | Blocked |
| Instructor direct `PATCH` on `lessons.is_video_hidden_by_admin` | **PASS** | Blocked by trigger |
| Client direct `INSERT` into `notifications` | **PASS** | Blocked by RLS |

---

## 7. Audit History Behavior

Verified immutable 4-event trail in `public.content_moderation_events` for Lesson 1 (`1ebe69b5-9949-41e9-ae96-a753deed3001`):
1. `video_url_changed` (`instructor`) — `https://youtu.be/JIJzwHWo-88` → `https://www.youtube.com/watch?v=M7lc1UVf-VE`
2. `admin_hide_video` (`super_admin`) — `"Workflow 04 QA test: temporary video moderation check"`
3. `instructor_correction_submitted` (`instructor`) — `https://www.youtube.com/watch?v=M7lc1UVf-VE` → `https://youtu.be/JIJzwHWo-88`
4. `admin_restore_content` (`super_admin`) — `"Workflow 04 QA test: verified restored original video"`

---

## 8 & 9. Real YouTube URL Change, Actual Playback & Audio Test (`PASS`)

- **Lesson Tested:** `ATH-5C93E` / Lesson 1 (`1ebe69b5-9949-41e9-ae96-a753deed3001`, *TypeScript Strict Mode & Interfaces*).
- **Original URL:** `https://youtu.be/JIJzwHWo-88` (`JIJzwHWo-88`).
- **Temporary Verified Public Replacement URL:** `https://www.youtube.com/watch?v=M7lc1UVf-VE` (`M7lc1UVf-VE`, *YouTube Developers Live: Embedded Web Player Customization* by Google for Developers, verified via YouTube oEmbed).
- **Instant Publication Result:** **PASS** — `POST /rest/v1/rpc/rpc_instructor_publish_lesson_change` returned `200`; student immediately saw `youtube-nocookie.com/embed/M7lc1UVf-VE?rel=0` without Admin approval.
- **Actual Playback & Audio Evidence:** **PASS** — Performed user-initiated click on `"Play video"` inside the embedded iframe; controls transitioned to `"Pause video"` with active unmuted audio (`button "Mute"`), elapsed time advanced (`"Time elapsed 8 seconds"` → `"Time elapsed 14 seconds"` of `22:24`), and live `googlevideo.com` media stream returned HTTP `200` with YouTube `/api/stats/playback` & `/api/stats/watchtime` `204` responses.
- **Final QA Restoration:** **PASS** — Restored original URL `https://youtu.be/JIJzwHWo-88` (`JIJzwHWo-88`) and verified in DB (`status: published`, `is_hidden_by_admin: false`, `is_video_hidden_by_admin: false`, `admin_moderation_status: none`).

---

## 10, 11 & 12. Admin Hide/Restore E2E, Student Access & Progress Preservation (`PASS`)

- **Admin Hide Video:** **PASS** — Student saw `0` iframes and `"Video Temporarily Hidden During Review"` alert while `"Course Syllabus PDF"` (`Download Resource`), `"Personal Lesson Notes"`, and Lesson 2 (`Type Narrowing Reference Guide`) remained fully accessible.
- **Instructor Correction:** **PASS** — Instructor saw exact reason `"Workflow 04 QA test: temporary video moderation check"`, submitted restored URL `https://youtu.be/JIJzwHWo-88`, and content stayed hidden (`Correction Submitted — Awaiting Admin Restoration`) until Admin restored it.
- **Admin Restore:** **PASS** — Admin clicked `Restore Content` with mandatory reason; student immediately regained playback of `JIJzwHWo-88`.
- **Progress Preservation:** **PASS** — Student's `Completed ✓ (Undo)` (`1 of 3 lessons completed`, `33%`), saved playback position `150` (`2:30`), and saved note (`"Verified strict mode interfaces and saved QA note."`) remained 100% intact across all edits, hides, and restorations.

---

## 13. Desktop, Mobile (`375px`), Arabic/English & Console Results (`PASS`)

- **Mobile `375x812` on `/admin/moderation` (populated cards):** `scrollWidth: 375`, `innerWidth: 375`, `overflowPx: 0` (**PASS**).
- **Console Errors / Warnings:** `0` across all 5 E2E stages (**PASS**).
- **Failed Network Requests (4xx/5xx):** `0` across all 5 E2E stages (**PASS**).

---

## 14. Git Commits & Vercel Deployment

- **Commits on `main`:** `653473f` (Workflow 04 implementation + Migration 0015), `2481a71` (Migration 0016), plus this report commit.
- **Vercel Production Deployment:** `dpl_HEfafAF799P2jVUh1zqRcdNBG9Gu` (`READY`, `https://athar-academy-peach.vercel.app`).

---

## 15. Remaining Blockers

- **None** for Workflow 04. All acceptance criteria are **PASS** and verified live on production.
- *(Unrelated existing platform-level advisory: Supabase `auth_leaked_password_protection` remains a Supabase Pro-plan Dashboard setting.)*

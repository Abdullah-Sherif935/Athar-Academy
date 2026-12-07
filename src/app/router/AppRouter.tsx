import { lazy, Suspense } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { PublicLayout } from '../../components/layout/PublicLayout';
import { HomePage } from '../../features/public/pages/HomePage';
import { NotFoundPage } from '../../features/public/pages/NotFoundPage';

// Public secondary pages (lazy-loaded)
const AboutPage = lazy(() =>
  import('../../features/public/pages/AboutPage').then((m) => ({ default: m.AboutPage })),
);
const CoursesPage = lazy(() =>
  import('../../features/public/pages/CoursesPage').then((m) => ({ default: m.CoursesPage })),
);
const CourseDetailsPage = lazy(() =>
  import('../../features/public/pages/CourseDetailsPage').then((m) => ({
    default: m.CourseDetailsPage,
  })),
);
const DisciplinesPage = lazy(() =>
  import('../../features/public/pages/DisciplinesPage').then((m) => ({
    default: m.DisciplinesPage,
  })),
);
const DisciplineDetailsPage = lazy(() =>
  import('../../features/public/pages/DisciplineDetailsPage').then((m) => ({
    default: m.DisciplineDetailsPage,
  })),
);
const InstructorsPage = lazy(() =>
  import('../../features/public/pages/InstructorsPage').then((m) => ({
    default: m.InstructorsPage,
  })),
);
const InstructorProfilePage = lazy(() =>
  import('../../features/public/pages/InstructorProfilePage').then((m) => ({
    default: m.InstructorProfilePage,
  })),
);
const LoginPage = lazy(() =>
  import('../../features/public/pages/LoginPage').then((m) => ({ default: m.LoginPage })),
);
const RegisterPage = lazy(() =>
  import('../../features/public/pages/RegisterPage').then((m) => ({ default: m.RegisterPage })),
);
const SetPasswordPage = lazy(() =>
  import('../../features/public/pages/SetPasswordPage').then((m) => ({
    default: m.SetPasswordPage,
  })),
);

// Route-scoped Student portal shell (Provider + Layout) & pages
const StudentPortalShell = lazy(async () => {
  const [{ StudentDemoProvider }, { StudentLayout }] = await Promise.all([
    import('../../features/student/context/StudentDemoContext'),
    import('../../features/student/components/StudentLayout'),
  ]);
  return {
    default: function StudentPortalShellInner() {
      return (
        <StudentDemoProvider>
          <StudentLayout />
        </StudentDemoProvider>
      );
    },
  };
});
const StudentDashboardPage = lazy(() =>
  import('../../features/student/pages/StudentDashboardPage').then((m) => ({
    default: m.StudentDashboardPage,
  })),
);
const MyLearningPage = lazy(() =>
  import('../../features/student/pages/MyLearningPage').then((m) => ({
    default: m.MyLearningPage,
  })),
);
const ExploreCoursesPage = lazy(() =>
  import('../../features/student/pages/ExploreCoursesPage').then((m) => ({
    default: m.ExploreCoursesPage,
  })),
);
const StudentExploreCourseDetailsPage = lazy(() =>
  import('../../features/student/pages/StudentExploreCourseDetailsPage').then((m) => ({
    default: m.StudentExploreCourseDetailsPage,
  })),
);
const EnrollmentRequestsPage = lazy(() =>
  import('../../features/student/pages/EnrollmentRequestsPage').then((m) => ({
    default: m.EnrollmentRequestsPage,
  })),
);
const StudentCourseOverviewPage = lazy(() =>
  import('../../features/student/pages/StudentCourseOverviewPage').then((m) => ({
    default: m.StudentCourseOverviewPage,
  })),
);
const LessonClassroomPage = lazy(() =>
  import('../../features/student/pages/LessonClassroomPage').then((m) => ({
    default: m.LessonClassroomPage,
  })),
);
const LearningProgressPage = lazy(() =>
  import('../../features/student/pages/LearningProgressPage').then((m) => ({
    default: m.LearningProgressPage,
  })),
);
const CertificatesPage = lazy(() =>
  import('../../features/student/pages/CertificatesPage').then((m) => ({
    default: m.CertificatesPage,
  })),
);
const CommunityListPage = lazy(() =>
  import('../../features/student/pages/CommunityListPage').then((m) => ({
    default: m.CommunityListPage,
  })),
);
const CourseCommunityPage = lazy(() =>
  import('../../features/student/pages/CourseCommunityPage').then((m) => ({
    default: m.CourseCommunityPage,
  })),
);
const MessagesPage = lazy(() =>
  import('../../features/student/pages/MessagesPage').then((m) => ({ default: m.MessagesPage })),
);
const ConversationPage = lazy(() =>
  import('../../features/student/pages/ConversationPage').then((m) => ({
    default: m.ConversationPage,
  })),
);
const NotificationsPage = lazy(() =>
  import('../../features/student/pages/NotificationsPage').then((m) => ({
    default: m.NotificationsPage,
  })),
);
const StudentProfilePage = lazy(() =>
  import('../../features/student/pages/StudentProfilePage').then((m) => ({
    default: m.StudentProfilePage,
  })),
);
const BecomeInstructorPage = lazy(() =>
  import('../../features/student/pages/BecomeInstructorPage').then((m) => ({
    default: m.BecomeInstructorPage,
  })),
);
const StudentSettingsPage = lazy(() =>
  import('../../features/student/pages/StudentSettingsPage').then((m) => ({
    default: m.StudentSettingsPage,
  })),
);

// Route-scoped Instructor portal shell (Provider + Layout) & pages
const InstructorPortalShell = lazy(async () => {
  const [{ InstructorDemoProvider }, { InstructorLayout }] = await Promise.all([
    import('../../features/instructor/context/InstructorDemoContext'),
    import('../../features/instructor/components/InstructorLayout'),
  ]);
  return {
    default: function InstructorPortalShellInner() {
      return (
        <InstructorDemoProvider>
          <InstructorLayout />
        </InstructorDemoProvider>
      );
    },
  };
});
const InstructorDashboardPage = lazy(() =>
  import('../../features/instructor/pages/InstructorDashboardPage').then((m) => ({
    default: m.InstructorDashboardPage,
  })),
);
const InstructorCoursesPage = lazy(() =>
  import('../../features/instructor/pages/InstructorCoursesPage').then((m) => ({
    default: m.InstructorCoursesPage,
  })),
);
const CourseProposalPage = lazy(() =>
  import('../../features/instructor/pages/CourseProposalPage').then((m) => ({
    default: m.CourseProposalPage,
  })),
);
const InstructorCourseManagementPage = lazy(() =>
  import('../../features/instructor/pages/InstructorCourseManagementPage').then((m) => ({
    default: m.InstructorCourseManagementPage,
  })),
);
const EditCoursePage = lazy(() =>
  import('../../features/instructor/pages/EditCoursePage').then((m) => ({
    default: m.EditCoursePage,
  })),
);
const LessonManagementPage = lazy(() =>
  import('../../features/instructor/pages/LessonManagementPage').then((m) => ({
    default: m.LessonManagementPage,
  })),
);
const CoursePreviewPage = lazy(() =>
  import('../../features/instructor/pages/CoursePreviewPage').then((m) => ({
    default: m.CoursePreviewPage,
  })),
);
const LessonBuilderPage = lazy(() =>
  import('../../features/instructor/pages/LessonBuilderPage').then((m) => ({
    default: m.LessonBuilderPage,
  })),
);
const InstructorEnrollmentsPage = lazy(() =>
  import('../../features/instructor/pages/InstructorEnrollmentsPage').then((m) => ({
    default: m.InstructorEnrollmentsPage,
  })),
);
const InstructorEnrollmentDetailsPage = lazy(() =>
  import('../../features/instructor/pages/InstructorEnrollmentDetailsPage').then((m) => ({
    default: m.InstructorEnrollmentDetailsPage,
  })),
);
const InstructorCertificatesPage = lazy(() =>
  import('../../features/instructor/pages/InstructorCertificatesPage').then((m) => ({
    default: m.InstructorCertificatesPage,
  })),
);
const InstructorStudentsPage = lazy(() =>
  import('../../features/instructor/pages/InstructorStudentsPage').then((m) => ({
    default: m.InstructorStudentsPage,
  })),
);
const StudentDetailsPage = lazy(() =>
  import('../../features/instructor/pages/StudentDetailsPage').then((m) => ({
    default: m.StudentDetailsPage,
  })),
);
const InstructorAnalyticsPage = lazy(() =>
  import('../../features/instructor/pages/InstructorAnalyticsPage').then((m) => ({
    default: m.InstructorAnalyticsPage,
  })),
);
const InstructorCommunityListPage = lazy(() =>
  import('../../features/instructor/pages/InstructorCommunityListPage').then((m) => ({
    default: m.InstructorCommunityListPage,
  })),
);
const CommunityManagementPage = lazy(() =>
  import('../../features/instructor/pages/CommunityManagementPage').then((m) => ({
    default: m.CommunityManagementPage,
  })),
);
const AnnouncementsPage = lazy(() =>
  import('../../features/instructor/pages/AnnouncementsPage').then((m) => ({
    default: m.AnnouncementsPage,
  })),
);
const InstructorMessagesPage = lazy(() =>
  import('../../features/instructor/pages/InstructorMessagesPage').then((m) => ({
    default: m.InstructorMessagesPage,
  })),
);
const InstructorConversationPage = lazy(() =>
  import('../../features/instructor/pages/InstructorConversationPage').then((m) => ({
    default: m.InstructorConversationPage,
  })),
);
const InstructorOwnProfilePage = lazy(() =>
  import('../../features/instructor/pages/InstructorOwnProfilePage').then((m) => ({
    default: m.InstructorOwnProfilePage,
  })),
);
const InstructorSettingsPage = lazy(() =>
  import('../../features/instructor/pages/InstructorSettingsPage').then((m) => ({
    default: m.InstructorSettingsPage,
  })),
);

// Route-scoped Admin portal layout & pages
const AdminLayout = lazy(() =>
  import('../../features/admin/components/AdminLayout').then((m) => ({ default: m.AdminLayout })),
);
const AdminDashboardPage = lazy(() =>
  import('../../features/admin/pages/AdminDashboardPage').then((m) => ({
    default: m.AdminDashboardPage,
  })),
);
const AdminStudentsPage = lazy(() =>
  import('../../features/admin/pages/AdminStudentsPage').then((m) => ({
    default: m.AdminStudentsPage,
  })),
);
const AdminStudentDetailsPage = lazy(() =>
  import('../../features/admin/pages/AdminStudentDetailsPage').then((m) => ({
    default: m.AdminStudentDetailsPage,
  })),
);
const AdminInstructorsPage = lazy(() =>
  import('../../features/admin/pages/AdminInstructorsPage').then((m) => ({
    default: m.AdminInstructorsPage,
  })),
);
const AdminInstructorDetailsPage = lazy(() =>
  import('../../features/admin/pages/AdminInstructorDetailsPage').then((m) => ({
    default: m.AdminInstructorDetailsPage,
  })),
);
const AdminCoursesPage = lazy(() =>
  import('../../features/admin/pages/AdminCoursesPage').then((m) => ({
    default: m.AdminCoursesPage,
  })),
);
const AdminCourseDetailsPage = lazy(() =>
  import('../../features/admin/pages/AdminCourseDetailsPage').then((m) => ({
    default: m.AdminCourseDetailsPage,
  })),
);
const AdminDisciplinesPage = lazy(() =>
  import('../../features/admin/pages/AdminDisciplinesPage').then((m) => ({
    default: m.AdminDisciplinesPage,
  })),
);
const AdminEnrollmentsPage = lazy(() =>
  import('../../features/admin/pages/AdminEnrollmentsPage').then((m) => ({
    default: m.AdminEnrollmentsPage,
  })),
);
const AdminPromoCodesPage = lazy(() =>
  import('../../features/admin/pages/AdminPromoCodesPage').then((m) => ({
    default: m.AdminPromoCodesPage,
  })),
);
const AdminApprovalsPage = lazy(() =>
  import('../../features/admin/pages/AdminApprovalsPage').then((m) => ({
    default: m.AdminApprovalsPage,
  })),
);
const AdminModerationPage = lazy(() =>
  import('../../features/admin/pages/AdminModerationPage').then((m) => ({
    default: m.AdminModerationPage,
  })),
);
const AdminReviewsPage = lazy(() =>
  import('../../features/admin/pages/AdminReviewsPage').then((m) => ({
    default: m.AdminReviewsPage,
  })),
);
const AdminCommunityPage = lazy(() =>
  import('../../features/admin/pages/AdminCommunityPage').then((m) => ({
    default: m.AdminCommunityPage,
  })),
);
const AdminAnalyticsPage = lazy(() =>
  import('../../features/admin/pages/AdminAnalyticsPage').then((m) => ({
    default: m.AdminAnalyticsPage,
  })),
);
const AdminNotificationsPage = lazy(() =>
  import('../../features/admin/pages/AdminNotificationsPage').then((m) => ({
    default: m.AdminNotificationsPage,
  })),
);
const AdminSettingsPage = lazy(() =>
  import('../../features/admin/pages/AdminSettingsPage').then((m) => ({
    default: m.AdminSettingsPage,
  })),
);

function RouteLoadingFallback() {
  return (
    <div
      style={{
        minHeight: '50vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        padding: '2rem',
        color: 'var(--text-secondary)',
      }}
      role="status"
      aria-live="polite"
    >
      <div style={{ display: 'flex', flexDirection: 'column', alignItems: 'center', gap: '0.75rem' }}>
        <div
          style={{
            width: 32,
            height: 32,
            borderRadius: '50%',
            border: '3px solid var(--border-subtle, rgba(148,163,184,0.3))',
            borderTopColor: 'var(--brand-primary, #1B4B8A)',
            animation: 'spin 0.8s linear infinite',
          }}
          aria-hidden="true"
        />
        <span className="text-body-sm">...</span>
      </div>
    </div>
  );
}

export function AppRouter() {
  return (
    <BrowserRouter>
      <Suspense fallback={<RouteLoadingFallback />}>
        <Routes>
          <Route element={<PublicLayout />}>
            <Route path="/" element={<HomePage />} />
            <Route path="/about" element={<AboutPage />} />
            <Route path="/disciplines" element={<DisciplinesPage />} />
            <Route path="/disciplines/:slug" element={<DisciplineDetailsPage />} />
            <Route path="/courses" element={<CoursesPage />} />
            <Route path="/courses/:slug" element={<CourseDetailsPage />} />
            <Route path="/instructors" element={<InstructorsPage />} />
            <Route path="/instructors/:slug" element={<InstructorProfilePage />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/register" element={<RegisterPage />} />
            <Route path="/set-password" element={<SetPasswordPage />} />
            <Route path="*" element={<NotFoundPage />} />
          </Route>

          <Route path="/student" element={<StudentPortalShell />}>
            <Route index element={<StudentDashboardPage />} />
            <Route path="my-learning" element={<MyLearningPage />} />
            <Route path="courses" element={<Navigate to="/student/my-learning" replace />} />
            <Route path="explore-courses" element={<ExploreCoursesPage />} />
            <Route path="explore-courses/:courseId" element={<StudentExploreCourseDetailsPage />} />
            <Route path="enrollment-requests" element={<EnrollmentRequestsPage />} />
            <Route path="courses/:courseId" element={<StudentCourseOverviewPage />} />
            <Route path="courses/:courseId/lessons/:lessonId" element={<LessonClassroomPage />} />
            <Route path="progress" element={<LearningProgressPage />} />
            <Route path="certificates" element={<CertificatesPage />} />
            <Route path="community" element={<CommunityListPage />} />
            <Route path="community/:courseId" element={<CourseCommunityPage />} />
            <Route path="messages" element={<MessagesPage />} />
            <Route path="messages/:conversationId" element={<ConversationPage />} />
            <Route path="notifications" element={<NotificationsPage />} />
            <Route path="profile" element={<StudentProfilePage />} />
            <Route path="become-instructor" element={<BecomeInstructorPage />} />
            <Route path="settings" element={<StudentSettingsPage />} />
            <Route path="*" element={<NotFoundPage />} />
          </Route>

          <Route path="/instructor" element={<InstructorPortalShell />}>
            <Route index element={<InstructorDashboardPage />} />
            <Route path="courses" element={<InstructorCoursesPage />} />
            <Route path="courses/new" element={<CourseProposalPage />} />
            <Route path="courses/:courseId" element={<InstructorCourseManagementPage />} />
            <Route path="courses/:courseId/edit" element={<EditCoursePage />} />
            <Route path="courses/:courseId/curriculum" element={<LessonManagementPage />} />
            <Route path="courses/:courseId/preview" element={<CoursePreviewPage />} />
            <Route path="courses/:courseId/lessons" element={<LessonManagementPage />} />
            <Route path="courses/:courseId/lessons/:lessonId" element={<LessonBuilderPage />} />
            <Route path="enrollments" element={<InstructorEnrollmentsPage />} />
            <Route path="enrollments/:enrollmentId" element={<InstructorEnrollmentDetailsPage />} />
            <Route path="certificates" element={<InstructorCertificatesPage />} />
            <Route path="students" element={<InstructorStudentsPage />} />
            <Route path="students/:studentId" element={<StudentDetailsPage />} />
            <Route path="analytics" element={<InstructorAnalyticsPage />} />
            <Route path="community" element={<InstructorCommunityListPage />} />
            <Route path="community/:courseId" element={<CommunityManagementPage />} />
            <Route path="announcements" element={<AnnouncementsPage />} />
            <Route path="messages" element={<InstructorMessagesPage />} />
            <Route path="messages/:conversationId" element={<InstructorConversationPage />} />
            <Route path="profile" element={<InstructorOwnProfilePage />} />
            <Route path="settings" element={<InstructorSettingsPage />} />
            <Route path="*" element={<NotFoundPage />} />
          </Route>

          <Route path="/admin" element={<AdminLayout />}>
            <Route index element={<AdminDashboardPage />} />
            <Route path="students" element={<AdminStudentsPage />} />
            <Route path="students/:studentId" element={<AdminStudentDetailsPage />} />
            <Route path="instructors" element={<AdminInstructorsPage />} />
            <Route path="instructors/:instructorId" element={<AdminInstructorDetailsPage />} />
            <Route path="courses" element={<AdminCoursesPage />} />
            <Route path="courses/:courseId" element={<AdminCourseDetailsPage />} />
            <Route path="disciplines" element={<AdminDisciplinesPage />} />
            <Route path="enrollments" element={<AdminEnrollmentsPage />} />
            <Route path="promo-codes" element={<AdminPromoCodesPage />} />
            <Route path="approvals" element={<AdminApprovalsPage />} />
            <Route path="moderation" element={<AdminModerationPage />} />
            <Route path="reviews" element={<AdminReviewsPage />} />
            <Route path="community" element={<AdminCommunityPage />} />
            <Route path="analytics" element={<AdminAnalyticsPage />} />
            <Route path="notifications" element={<AdminNotificationsPage />} />
            <Route path="settings" element={<AdminSettingsPage />} />
            <Route path="*" element={<NotFoundPage />} />
          </Route>
        </Routes>
      </Suspense>
    </BrowserRouter>
  );
}

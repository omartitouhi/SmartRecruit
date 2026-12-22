import { useEffect } from "react";
import { Route, Routes, useLocation } from "react-router-dom";
import { RequireRole } from "./auth/RequireRole";
import { FeatureGate } from "./components/FeatureGate";
import { AppLayout } from "./components/layout/AppLayout";
import { PublicLayout } from "./components/layout/PublicLayout";
import { AdminAuditPage } from "./pages/admin/AdminAuditPage";
import { AdminDashboardPage } from "./pages/admin/AdminDashboardPage";
import { AdminJobsPage } from "./pages/admin/AdminJobsPage";
import { AdminReviewsPage } from "./pages/admin/AdminReviewsPage";
import { AdminUsersPage } from "./pages/admin/AdminUsersPage";
import { LoginPage } from "./pages/auth/LoginPage";
import { ForgotPasswordPage, ResetPasswordPage } from "./pages/auth/PasswordPages";
import { VerifyEmailPage } from "./pages/auth/VerifyEmailPage";
import { RegisterPage } from "./pages/auth/RegisterPage";
import { ApplicationsPage } from "./pages/candidate/ApplicationsPage";
import { CandidateDashboardPage } from "./pages/candidate/CandidateDashboardPage";
import { CompanyPage } from "./pages/candidate/CompanyPage";
import { CandidateProfilePage } from "./pages/candidate/CandidateProfilePage";
import { JobDetailPage } from "./pages/candidate/JobDetailPage";
import { JobSearchPage } from "./pages/candidate/JobSearchPage";
import { MatchScorePage } from "./pages/candidate/MatchScorePage";
import { RecommendationsPage } from "./pages/candidate/RecommendationsPage";
import { SavedJobsPage } from "./pages/candidate/SavedJobsPage";
import { ForbiddenPage } from "./pages/ForbiddenPage";
import { LandingPage } from "./pages/LandingPage";
import { NotFoundPage } from "./pages/NotFoundPage";
import { CandidateRankingPage } from "./pages/recruiter/CandidateRankingPage";
import { AcceptInvitationPage } from "./pages/recruiter/AcceptInvitationPage";
import { CompanyProfilePage } from "./pages/recruiter/CompanyProfilePage";
import { EditJobPage } from "./pages/recruiter/EditJobPage";
import { NewJobPage } from "./pages/recruiter/NewJobPage";
import { RecruiterDashboardPage } from "./pages/recruiter/RecruiterDashboardPage";
import { RecruiterJobsPage } from "./pages/recruiter/RecruiterJobsPage";
import { SharedCompanyPage, SharedJobPage } from "./pages/public/SharedPages";
import { RecruiterProfilePage } from "./pages/recruiter/RecruiterProfilePage";
import { CalendarCallbackPage } from "./pages/recruiter/CalendarCallbackPage";
import { TalentSearchPage } from "./pages/recruiter/TalentSearchPage";
import { TeamPage } from "./pages/recruiter/TeamPage";

/** Scroll to the top on page change (not on query-string changes such as filters). */
function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);
  return null;
}

function App() {
  return (
    <>
      <ScrollToTop />
      <Routes>
        <Route element={<PublicLayout />}>
          <Route index element={<LandingPage />} />
          <Route path="login" element={<LoginPage />} />
          <Route path="register" element={<RegisterPage />} />
          <Route path="forgot-password" element={<ForgotPasswordPage />} />
          <Route path="reset-password" element={<ResetPasswordPage />} />
          <Route path="verify-email" element={<VerifyEmailPage />} />
          <Route path="forbidden" element={<ForbiddenPage />} />
          <Route path="jobs/:jobId" element={<SharedJobPage />} />
          <Route path="companies/:companyId" element={<SharedCompanyPage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>

        <Route element={<RequireRole roles={["CANDIDATE"]}><AppLayout /></RequireRole>}>
          <Route path="candidate" element={<CandidateDashboardPage />} />
          <Route path="candidate/recommendations" element={<FeatureGate flag="ai-recommendation"><RecommendationsPage /></FeatureGate>} />
          <Route path="candidate/profile" element={<CandidateProfilePage />} />
          <Route path="candidate/jobs" element={<JobSearchPage />} />
          <Route path="candidate/jobs/:jobId" element={<JobDetailPage />} />
          <Route path="candidate/applications" element={<ApplicationsPage />} />
          <Route path="candidate/match/:jobId" element={<MatchScorePage />} />
          <Route path="candidate/saved" element={<SavedJobsPage />} />
          <Route path="candidate/companies/:companyId" element={<CompanyPage />} />
        </Route>

        <Route element={<RequireRole roles={["RECRUITER"]}><AppLayout /></RequireRole>}>
          <Route path="recruiter" element={<RecruiterDashboardPage />} />
          <Route path="recruiter/jobs" element={<RecruiterJobsPage />} />
          <Route path="recruiter/talents" element={<TalentSearchPage />} />
          <Route path="recruiter/company" element={<CompanyProfilePage />} />
          <Route path="recruiter/team" element={<TeamPage />} />
          <Route path="recruiter/profile" element={<RecruiterProfilePage />} />
          <Route path="recruiter/calendar/callback/:provider" element={<CalendarCallbackPage />} />
          <Route path="accept-invitation" element={<AcceptInvitationPage />} />
          <Route path="recruiter/jobs/new" element={<NewJobPage />} />
          <Route path="recruiter/jobs/:jobId/candidates" element={<CandidateRankingPage />} />
          <Route path="recruiter/jobs/:jobId/edit" element={<EditJobPage />} />
        </Route>

        <Route element={<RequireRole roles={["ADMIN"]}><AppLayout /></RequireRole>}>
          <Route path="admin" element={<AdminDashboardPage />} />
          <Route path="admin/users" element={<AdminUsersPage />} />
          <Route path="admin/jobs" element={<AdminJobsPage />} />
          <Route path="admin/reviews" element={<AdminReviewsPage />} />
          <Route path="admin/audit-log" element={<AdminAuditPage />} />
        </Route>
      </Routes>
    </>
  );
}

export default App;

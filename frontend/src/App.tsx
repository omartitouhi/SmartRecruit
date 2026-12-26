import { useEffect, useRef } from "react";
import { Route, Routes, useLocation } from "react-router-dom";
import { RequireRole } from "./auth/RequireRole";
import { FeatureGate } from "./components/FeatureGate";
import { AppLayout } from "./components/layout/AppLayout";
import { PublicLayout } from "./components/layout/PublicLayout";
import { rememberSource } from "./lib/applicationSource";
import { AdminAuditPage } from "./pages/admin/AdminAuditPage";
import { AdminControlPage } from "./pages/admin/AdminControlPage";
import { AdminDashboardPage } from "./pages/admin/AdminDashboardPage";
import { AdminFairnessPage } from "./pages/admin/AdminFairnessPage";
import { AdminJobsPage } from "./pages/admin/AdminJobsPage";
import { AdminReviewsPage } from "./pages/admin/AdminReviewsPage";
import { AdminSupportPage } from "./pages/admin/AdminSupportPage";
import { AdminUsersPage } from "./pages/admin/AdminUsersPage";
import { LoginPage } from "./pages/auth/LoginPage";
import { ForgotPasswordPage, ResetPasswordPage } from "./pages/auth/PasswordPages";
import { OAuthCallbackPage } from "./pages/auth/OAuthCallbackPage";
import { VerifyEmailPage } from "./pages/auth/VerifyEmailPage";
import { RegisterPage } from "./pages/auth/RegisterPage";
import { ApplicationsPage } from "./pages/candidate/ApplicationsPage";
import { CandidateDashboardPage } from "./pages/candidate/CandidateDashboardPage";
import { CareerPathPage } from "./pages/candidate/CareerPathPage";
import { CompanyPage } from "./pages/candidate/CompanyPage";
import { CandidateProfilePage } from "./pages/candidate/CandidateProfilePage";
import { JobDetailPage } from "./pages/candidate/JobDetailPage";
import { JobSearchPage } from "./pages/candidate/JobSearchPage";
import { MatchScorePage } from "./pages/candidate/MatchScorePage";
import { RecommendationsPage } from "./pages/candidate/RecommendationsPage";
import { MyFirstInterviewPage } from "./pages/candidate/MyFirstInterviewPage";
import { MyOfferPage } from "./pages/candidate/MyOfferPage";
import { MentoringPage } from "./pages/candidate/MentoringPage";
import { MentorPage } from "./pages/recruiter/MentorPage";
import { MentoringRoomPage } from "./pages/MentoringRoomPage";
import { ReferencePage } from "./pages/public/ReferencePage";
import { EventsPage } from "./pages/candidate/EventsPage";
import { MarketPage } from "./pages/candidate/MarketPage";
import { PracticePage } from "./pages/candidate/PracticePage";
import { PracticeReportPage, PracticeReportsPage } from "./pages/candidate/PracticeReportsPage";
import { TakeTestPage } from "./pages/candidate/TakeTestPage";
import { TrackedPage } from './pages/candidate/TrackedPage';
import { TrackerComparePage } from './pages/candidate/TrackerComparePage';
import { TrackerExtensionPage } from './pages/candidate/TrackerExtensionPage';
import { TrackerNewPage } from './pages/candidate/TrackerNewPage';
import { TrackerPage } from './pages/candidate/TrackerPage';
import { SavedJobsPage } from "./pages/candidate/SavedJobsPage";
import { HelpPage } from "./pages/HelpPage";
import { InterviewRoomPage } from "./pages/InterviewRoomPage";
import { SecurityPage } from "./pages/SecurityPage";
import { ForbiddenPage } from "./pages/ForbiddenPage";
import { LandingPage } from "./pages/LandingPage";
import { NotFoundPage } from "./pages/NotFoundPage";
import { CandidateRankingPage } from "./pages/recruiter/CandidateRankingPage";
import { AcceptInvitationPage } from "./pages/recruiter/AcceptInvitationPage";
import { CampaignsPage } from "./pages/recruiter/CampaignsPage";
import { CompanyMessagesPage } from "./pages/candidate/CompanyMessagesPage";
import { CvImportPage } from "./pages/recruiter/CvImportPage";
import { CompanyProfilePage } from "./pages/recruiter/CompanyProfilePage";
import { MessageTemplatesPage } from "./pages/recruiter/MessageTemplatesPage";
import { ApprovalsPage } from "./pages/recruiter/ApprovalsPage";
import { CodeReviewPage } from "./pages/recruiter/CodeReviewPage";
import { JobTestPage } from "./pages/recruiter/JobTestPage";
import { CallNotesPage } from "./pages/recruiter/CallNotesPage";
import { FirstInterviewPage } from "./pages/recruiter/FirstInterviewPage";
import { FirstInterviewSetupPage } from "./pages/recruiter/FirstInterviewSetupPage";
import { OfferPage } from "./pages/recruiter/OfferPage";
import { OffersPage } from "./pages/recruiter/OffersPage";
import { OfferTemplatesPage } from "./pages/recruiter/OfferTemplatesPage";
import { FairnessPage } from "./pages/recruiter/FairnessPage";
import { EditJobPage } from "./pages/recruiter/EditJobPage";
import { NewJobPage } from "./pages/recruiter/NewJobPage";
import { RecruiterDashboardPage } from "./pages/recruiter/RecruiterDashboardPage";
import { RecruiterEventsPage } from "./pages/recruiter/RecruiterEventsPage";
import { RecruiterJobsPage } from "./pages/recruiter/RecruiterJobsPage";
import { PipelinePage } from "./pages/recruiter/PipelinePage";
import { PortfolioPage } from "./pages/public/PortfolioPage";
import { QuickApplyPage } from "./pages/public/QuickApplyPage";
import { CareerSitePage } from "./pages/public/CareerSitePage";
import { EmbeddedJobsPage } from "./pages/public/EmbeddedJobsPage";
import { JobBoardPage, SharedCompanyPage, SharedJobPage } from "./pages/public/SharedPages";
import { RecruiterProfilePage } from "./pages/recruiter/RecruiterProfilePage";
import { CalendarCallbackPage } from "./pages/recruiter/CalendarCallbackPage";
import { SubscriptionPage } from "./pages/recruiter/SubscriptionPage";
import { TalentPoolPage } from "./pages/recruiter/TalentPoolPage";
import { TalentSearchPage } from "./pages/recruiter/TalentSearchPage";
import { TeamPage } from "./pages/recruiter/TeamPage";

/** Scroll to the top on page change (not on query-string changes such as filters). */
function ScrollToTop() {
  const { pathname } = useLocation();
  const first = useRef(true);
  useEffect(() => {
    window.scrollTo(0, 0);
    if (first.current) {
      first.current = false;
      return;
    }
    // FE-UI-04: a screen reader starts the new page at its content, unless a field already took the focus.
    const main = document.getElementById("main");
    if (main && !main.contains(document.activeElement)) main.focus({ preventScroll: true });
  }, [pathname]);
  return null;
}

/** FE-DASH-05: remembers where an offer was found, before a redirect or the sign-in drops it from the address. */
function ApplicationSourceKeeper() {
  const { pathname, search } = useLocation();
  useEffect(() => rememberSource(pathname, search), [pathname, search]);
  return null;
}

function App() {
  return (
    <>
      <ScrollToTop />
      <ApplicationSourceKeeper />
      <Routes>
        <Route element={<PublicLayout />}>
          <Route index element={<LandingPage />} />
          <Route path="login" element={<LoginPage />} />
          <Route path="register" element={<RegisterPage />} />
          <Route path="forgot-password" element={<ForgotPasswordPage />} />
          <Route path="reset-password" element={<ResetPasswordPage />} />
          <Route path="verify-email" element={<VerifyEmailPage />} />
          <Route path="oauth/callback/:provider" element={<OAuthCallbackPage />} />
          <Route path="forbidden" element={<ForbiddenPage />} />
          <Route path="jobs" element={<JobBoardPage />} />
          <Route path="jobs/:jobId" element={<SharedJobPage />} />
          <Route path="jobs/:jobId/apply" element={<QuickApplyPage />} />
          <Route path="p/:slug" element={<PortfolioPage />} />
          <Route path="companies/:companyId" element={<SharedCompanyPage />} />
          <Route path="reference" element={<ReferencePage />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>

        <Route path="careers/:slug" element={<CareerSitePage />} />
        <Route path="embed/:slug" element={<EmbeddedJobsPage />} />

        <Route element={<RequireRole roles={["CANDIDATE"]}><AppLayout /></RequireRole>}>
          <Route path="candidate" element={<CandidateDashboardPage />} />
          <Route path="candidate/recommendations" element={<FeatureGate flag="ai-recommendation"><RecommendationsPage /></FeatureGate>} />
          <Route path="candidate/profile" element={<CandidateProfilePage />} />
          <Route path="candidate/jobs" element={<JobSearchPage />} />
          <Route path="candidate/jobs/:jobId" element={<JobDetailPage />} />
          <Route path="candidate/applications" element={<ApplicationsPage />} />
          <Route path="candidate/tracker" element={<TrackerPage />} />
          <Route path="candidate/tracker/new" element={<TrackerNewPage />} />
          <Route path="candidate/tracker/compare" element={<TrackerComparePage />} />
          <Route path="candidate/tracker/extension" element={<TrackerExtensionPage />} />
          <Route path="candidate/tracker/:trackedId" element={<TrackedPage />} />
          <Route path="candidate/tracker/:jobId/practice" element={<FeatureGate flag="ai-practice"><PracticePage external /></FeatureGate>} />
          <Route path="candidate/first-interview/:applicationId" element={<MyFirstInterviewPage />} />
          <Route path="candidate/offers/:applicationId" element={<MyOfferPage />} />
          <Route path="candidate/match/:jobId" element={<MatchScorePage />} />
          <Route path="candidate/mentoring" element={<FeatureGate flag="mentoring"><MentoringPage /></FeatureGate>} />
          <Route path="candidate/events" element={<FeatureGate flag="events"><EventsPage /></FeatureGate>} />
          <Route path="candidate/market" element={<MarketPage />} />
          <Route path="candidate/career" element={<FeatureGate flag="ai-career-path"><CareerPathPage /></FeatureGate>} />
          <Route path="candidate/company-messages" element={<FeatureGate flag="campaigns"><CompanyMessagesPage /></FeatureGate>} />
          <Route path="candidate/practice" element={<FeatureGate flag="ai-practice"><PracticeReportsPage /></FeatureGate>} />
          <Route path="candidate/practice/reports/:reportId" element={<FeatureGate flag="ai-practice"><PracticeReportPage /></FeatureGate>} />
          <Route path="candidate/practice/:jobId" element={<FeatureGate flag="ai-practice"><PracticePage /></FeatureGate>} />
          <Route path="candidate/tests/:jobId" element={<TakeTestPage />} />
          <Route path="candidate/saved" element={<SavedJobsPage />} />
          <Route path="candidate/companies/:companyId" element={<CompanyPage />} />
        </Route>

        <Route element={<RequireRole roles={["RECRUITER"]}><AppLayout /></RequireRole>}>
          <Route path="recruiter" element={<RecruiterDashboardPage />} />
          <Route path="recruiter/jobs" element={<RecruiterJobsPage />} />
          <Route path="recruiter/talents" element={<TalentSearchPage />} />
          <Route path="recruiter/talent-pool" element={<TalentPoolPage />} />
          <Route path="recruiter/imports" element={<FeatureGate flag="cv-import"><CvImportPage /></FeatureGate>} />
          <Route path="recruiter/campaigns" element={<FeatureGate flag="campaigns"><CampaignsPage /></FeatureGate>} />
          <Route path="recruiter/company" element={<CompanyProfilePage />} />
          <Route path="recruiter/team" element={<TeamPage />} />
          <Route path="recruiter/profile" element={<RecruiterProfilePage />} />
          <Route path="recruiter/calendar/callback/:provider" element={<CalendarCallbackPage />} />
          <Route path="accept-invitation" element={<AcceptInvitationPage />} />
          <Route path="recruiter/jobs/new" element={<NewJobPage />} />
          <Route path="recruiter/jobs/:jobId/candidates" element={<CandidateRankingPage />} />
          <Route path="recruiter/mentoring" element={<FeatureGate flag="mentoring"><MentorPage /></FeatureGate>} />
          <Route path="recruiter/events" element={<FeatureGate flag="events"><RecruiterEventsPage /></FeatureGate>} />
          <Route path="recruiter/offers" element={<OffersPage />} />
          <Route path="recruiter/offers/templates" element={<OfferTemplatesPage />} />
          <Route path="recruiter/offers/:applicationId" element={<OfferPage />} />
          <Route path="recruiter/fairness" element={<FairnessPage />} />
          <Route path="recruiter/subscription" element={<SubscriptionPage />} />
          <Route path="recruiter/templates" element={<MessageTemplatesPage />} />
          <Route path="recruiter/approvals" element={<ApprovalsPage />} />
          <Route path="recruiter/jobs/:jobId/test" element={<JobTestPage />} />
          <Route path="recruiter/pipeline" element={<PipelinePage />} />
          <Route path="recruiter/jobs/:jobId/first-interview" element={<FirstInterviewSetupPage />} />
          <Route path="recruiter/interview-notes/:applicationId" element={<CallNotesPage />} />
          <Route path="recruiter/first-interviews/:applicationId" element={<FirstInterviewPage />} />
          <Route path="recruiter/jobs/:jobId/pipeline" element={<PipelinePage />} />
          <Route path="recruiter/jobs/:jobId/test/:candidateId" element={<CodeReviewPage />} />
          <Route path="recruiter/jobs/:jobId/edit" element={<EditJobPage />} />
        </Route>

        <Route element={<RequireRole roles={["CANDIDATE", "RECRUITER"]}><AppLayout /></RequireRole>}>
          <Route path="help" element={<HelpPage />} />
          <Route path="mentoring/:sessionId" element={<FeatureGate flag="mentoring"><MentoringRoomPage /></FeatureGate>} />
          <Route path="interviews/:applicationId" element={<InterviewRoomPage />} />
        </Route>

        <Route element={<RequireRole roles={["CANDIDATE", "RECRUITER", "ADMIN"]}><AppLayout /></RequireRole>}>
          <Route path="security" element={<SecurityPage />} />
        </Route>

        <Route element={<RequireRole roles={["ADMIN"]}><AppLayout /></RequireRole>}>
          <Route path="admin" element={<AdminDashboardPage />} />
          <Route path="admin/users" element={<AdminUsersPage />} />
          <Route path="admin/jobs" element={<AdminJobsPage />} />
          <Route path="admin/reviews" element={<AdminReviewsPage />} />
          <Route path="admin/fairness" element={<AdminFairnessPage />} />
          <Route path="admin/support" element={<AdminSupportPage />} />
          <Route path="admin/control" element={<AdminControlPage />} />
          <Route path="admin/audit-log" element={<AdminAuditPage />} />
        </Route>
      </Routes>
    </>
  );
}

export default App;

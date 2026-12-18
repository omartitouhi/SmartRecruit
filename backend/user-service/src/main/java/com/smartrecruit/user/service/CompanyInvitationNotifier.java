package com.smartrecruit.user.service;

/**
 * Delivers an invitation link to the invited recruiter, by email since BE-NOTIF-02
 * ({@link MailCompanyInvitationNotifier}).
 */
public interface CompanyInvitationNotifier {

    void sendInvitation(String email, String companyName, String acceptLink);
}

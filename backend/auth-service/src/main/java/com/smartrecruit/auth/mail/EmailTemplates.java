package com.smartrecruit.auth.mail;

/**
 * French plain-text bodies of the emails sent by auth-service (BE-NOTIF-02, BE-AUTH-08).
 */
public final class EmailTemplates {

    static final String SIGNATURE = """

            L'équipe SmartRecruit

            --
            Cet e-mail a été envoyé automatiquement, merci de ne pas y répondre.
            """;

    private EmailTemplates() {
    }

    public static String passwordResetSubject() {
        return "Réinitialisation de votre mot de passe SmartRecruit";
    }

    public static String passwordResetBody(String link, long validityMinutes) {
        return """
                Bonjour,

                Vous avez demandé à réinitialiser le mot de passe de votre compte SmartRecruit.
                Pour choisir un nouveau mot de passe, ouvrez le lien ci-dessous :

                %s

                Ce lien est valable %d minutes et ne peut servir qu'une seule fois.
                Si vous n'êtes pas à l'origine de cette demande, ignorez cet e-mail : votre mot de passe reste inchangé.
                """.formatted(link, validityMinutes) + SIGNATURE;
    }

    public static String verificationSubject() {
        return "Confirmez votre adresse e-mail SmartRecruit";
    }

    public static String verificationBody(String link, long validityHours) {
        return """
                Bonjour,

                Bienvenue sur SmartRecruit ! Pour confirmer votre adresse e-mail, ouvrez le lien ci-dessous :

                %s

                Ce lien est valable %d heures et ne peut servir qu'une seule fois.
                Tant que votre adresse n'est pas confirmée, vous ne pouvez ni postuler ni publier d'offre.
                Si vous n'avez pas créé de compte, ignorez cet e-mail.
                """.formatted(link, validityHours) + SIGNATURE;
    }
}

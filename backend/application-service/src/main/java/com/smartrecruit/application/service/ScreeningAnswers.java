package com.smartrecruit.application.service;

import com.smartrecruit.application.client.JobDirectoryClient.ScreeningQuestion;
import com.smartrecruit.application.dto.ApplyRequest.Answer;
import com.smartrecruit.application.exception.ApiException;
import com.smartrecruit.application.model.ScreeningAnswer;
import org.springframework.http.HttpStatus;

import java.util.ArrayList;
import java.util.List;
import java.util.Objects;
import java.util.Set;

/** Checks the answers to the screening questions of an offer (BE-JOB-09). */
final class ScreeningAnswers {

    private static final Set<String> YES_NO = Set.of("YES", "NO");

    private ScreeningAnswers() {
    }

    /** Answers to questions the offer does not have are ignored; 400 for a missing or impossible answer. */
    static List<ScreeningAnswer> check(List<ScreeningQuestion> questions, List<Answer> given) {
        List<ScreeningAnswer> checked = new ArrayList<>();
        for (ScreeningQuestion question : questions) {
            String answer = given.stream().filter(a -> question.id().equals(a.questionId()))
                    .map(a -> ApplicationService.blankToNull(a.answer())).filter(Objects::nonNull).findFirst().orElse(null);
            if (answer == null && question.required()) {
                throw new ApiException(HttpStatus.BAD_REQUEST, "Réponse obligatoire : " + question.text());
            }
            if (answer != null && !possible(question, answer)) {
                throw new ApiException(HttpStatus.BAD_REQUEST, "Réponse non proposée : " + question.text());
            }
            checked.add(new ScreeningAnswer(question.id(), question.text(), answer,
                    question.expectedAnswer() == null ? null : question.expectedAnswer().equals(answer)));
        }
        return checked;
    }

    private static boolean possible(ScreeningQuestion question, String answer) {
        return switch (question.type()) {
            case "YES_NO" -> YES_NO.contains(answer);
            case "CHOICE" -> question.options() != null && question.options().contains(answer);
            default -> true;
        };
    }
}

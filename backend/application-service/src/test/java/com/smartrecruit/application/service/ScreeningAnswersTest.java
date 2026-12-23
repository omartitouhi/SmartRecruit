package com.smartrecruit.application.service;

import com.smartrecruit.application.client.JobDirectoryClient.ScreeningQuestion;
import com.smartrecruit.application.dto.ApplyRequest.Answer;
import com.smartrecruit.application.exception.ApiException;
import com.smartrecruit.application.model.ScreeningAnswer;
import org.junit.jupiter.api.Test;
import org.junit.jupiter.params.ParameterizedTest;
import org.junit.jupiter.params.provider.CsvSource;

import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** BE-JOB-09. */
class ScreeningAnswersTest {

    private static final UUID ID = UUID.randomUUID();

    private static List<ScreeningAnswer> check(String type, List<String> options, boolean required, String expected, String answer) {
        return ScreeningAnswers.check(List.of(new ScreeningQuestion(ID, "Permis ?", type, options, required, expected)),
                answer == null ? List.of() : List.of(new Answer(ID, answer)));
    }

    @Test
    void tellsWhetherTheAnswerIsTheExpectedOne() {
        assertThat(check("YES_NO", null, true, "YES", " YES ")).containsExactly(new ScreeningAnswer(ID, "Permis ?", "YES", true));
        assertThat(check("YES_NO", null, true, "YES", "NO").getFirst().matches()).isFalse();
        assertThat(check("YES_NO", null, true, null, "NO").getFirst().matches()).isNull();
    }

    @Test
    void anOptionalQuestionMayStayUnansweredButDoesNotMatchTheExpectedAnswer() {
        assertThat(check("TEXT", null, false, null, null).getFirst().answer()).isNull();
        assertThat(check("YES_NO", null, false, "YES", "  ").getFirst().matches()).isFalse();
    }

    @Test
    void aRequiredAnswerCannotBeMissingOrBlank() {
        for (String answer : new String[]{null, "  "}) {
            assertThatThrownBy(() -> check("TEXT", null, true, null, answer)).isInstanceOf(ApiException.class)
                    .hasMessage("Réponse obligatoire : Permis ?");
        }
    }

    @ParameterizedTest
    @CsvSource({"YES_NO,Peut-être", "YES_NO,yes", "CHOICE,Vert"})
    void anAnswerOutsideTheChoicesIsRefused(String type, String answer) {
        assertThatThrownBy(() -> check(type, List.of("Rouge", "Bleu"), false, null, answer)).isInstanceOf(ApiException.class)
                .hasMessage("Réponse non proposée : Permis ?");
    }

    @Test
    void aChoiceMustBeOneOfTheOptionsAndATextIsFree() {
        assertThat(check("CHOICE", List.of("Rouge", "Bleu"), true, null, "Bleu").getFirst().answer()).isEqualTo("Bleu");
        assertThat(check("TEXT", null, true, null, "Tout va").getFirst().answer()).isEqualTo("Tout va");
        assertThatThrownBy(() -> check("CHOICE", null, true, null, "Bleu")).isInstanceOf(ApiException.class);
    }

    @Test
    void answersToUnknownQuestionsAreIgnored() {
        assertThat(ScreeningAnswers.check(List.of(), List.of(new Answer(UUID.randomUUID(), "x")))).isEmpty();
    }
}

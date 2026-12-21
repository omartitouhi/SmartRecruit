package com.smartrecruit.application.service;

import com.smartrecruit.application.client.CandidateReadinessClient.CandidateLanguage;
import com.smartrecruit.application.client.CandidateReadinessClient.CandidateSkill;
import com.smartrecruit.application.exception.ApiException;
import com.smartrecruit.application.support.ApiTestSupport;
import com.smartrecruit.application.support.FakeServices;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.HttpStatus;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.assertj.core.api.Assertions.assertThatThrownBy;

/** BE-MATCH-01 / BE-MATCH-02 — scoring and cache validity. */
class MatchScoreServiceTest extends ApiTestSupport {

    @Autowired
    private MatchScoreService service;

    private final UUID candidateId = UUID.randomUUID();
    private final UUID jobId = UUID.randomUUID();
    private final Instant parsedAt = Instant.parse("2026-01-02T10:00:00.123456789Z");
    private final Instant jobUpdatedAt = Instant.parse("2026-01-01T10:00:00.987654321Z");

    @Test
    void missCallsAiAndStoresTheScore() {
        stubScore(80);

        var score = service.scoreFor(candidateId, jobId, parsedAt, jobUpdatedAt);

        assertThat(score.getScore()).isEqualTo(80);
        assertThat(score.getCriteria()).singleElement().satisfies(c -> assertThat(c.getLabel()).isEqualTo("Skills"));
        assertThat(FakeServices.calls(AI_SCORE)).singleElement().satisfies(call -> {
            assertThat(call.body()).contains(candidateId.toString()).contains(jobId.toString());
            assertThat(call.role()).isEqualTo("SERVICE");
            assertThat(call.h2cUpgrade()).isFalse();
        });
        assertThat(scoreCache.count()).isEqualTo(1);
    }

    @Test
    void unchangedPairIsServedFromCacheEvenWithNanosecondInstants() {
        stubScore(80);
        service.scoreFor(candidateId, jobId, parsedAt, jobUpdatedAt);
        stubScore(10);

        var score = service.scoreFor(candidateId, jobId, parsedAt, jobUpdatedAt);

        assertThat(score.getScore()).isEqualTo(80);
        assertThat(FakeServices.calls(AI_SCORE)).hasSize(1);
    }

    @Test
    void newCvAnalysisInvalidatesTheEntry() {
        stubScore(80);
        service.scoreFor(candidateId, jobId, parsedAt, jobUpdatedAt);
        stubScore(55);

        var score = service.scoreFor(candidateId, jobId, parsedAt.plusSeconds(60), jobUpdatedAt);

        assertThat(score.getScore()).isEqualTo(55);
        assertThat(FakeServices.calls(AI_SCORE)).hasSize(2);
        assertThat(scoreCache.count()).isEqualTo(1);
    }

    @Test
    void editedJobInvalidatesTheEntry() {
        stubScore(80);
        service.scoreFor(candidateId, jobId, parsedAt, jobUpdatedAt);
        stubScore(35);

        var score = service.scoreFor(candidateId, jobId, parsedAt, jobUpdatedAt.plusSeconds(60));

        assertThat(score.getScore()).isEqualTo(35);
        assertThat(service.scoreFor(candidateId, jobId, parsedAt, jobUpdatedAt.plusSeconds(60)).getScore()).isEqualTo(35);
        assertThat(FakeServices.calls(AI_SCORE)).hasSize(2);
    }

    @Test
    void otherPairsDoNotShareEntries() {
        stubScore(80);
        service.scoreFor(candidateId, jobId, parsedAt, jobUpdatedAt);

        service.scoreFor(UUID.randomUUID(), jobId, parsedAt, jobUpdatedAt);
        service.scoreFor(candidateId, UUID.randomUUID(), parsedAt, jobUpdatedAt);

        assertThat(FakeServices.calls(AI_SCORE)).hasSize(3);
        assertThat(scoreCache.count()).isEqualTo(3);
    }

    private double scoreWith(CandidateLanguage... languages) {
        return service.scoreFor(candidateId, jobId, parsedAt, jobUpdatedAt, List.of(), List.of(languages)).getScore();
    }

    private static CandidateLanguage language(String name, String level) {
        return new CandidateLanguage(name, level);
    }

    /** AI-MATCH-06. */
    @Test
    void languagesAreSentToTheAiWithOrWithoutLevel() {
        stubScore(80);

        scoreWith(language("Anglais", "B2"), language("Arabe", null), language(" ", "C1"));

        assertThat(FakeServices.calls(AI_SCORE)).singleElement().satisfies(call -> assertThat(call.body())
                .contains("\"candidateLanguages\":[{\"language\":\"Anglais\",\"level\":\"B2\"},{\"language\":\"Arabe\",\"level\":null}]")
                .doesNotContain("candidateSkills"));
    }

    @Test
    void languagesAreOmittedWhenThereAreNone() {
        stubScore(80);

        scoreWith();

        assertThat(FakeServices.calls(AI_SCORE)).singleElement()
                .satisfies(call -> assertThat(call.body()).doesNotContain("candidateLanguages"));
    }

    @Test
    void everyLanguageChangeInvalidatesTheEntry() {
        stubScore(80);
        scoreWith();
        stubScore(70);
        assertThat(scoreWith(language("Anglais", null))).isEqualTo(70);
        stubScore(60);
        assertThat(scoreWith(language("Anglais", "B2"))).isEqualTo(60);
        stubScore(50);
        assertThat(scoreWith(language("Anglais", "C1"))).isEqualTo(50);
        stubScore(40);
        assertThat(scoreWith()).isEqualTo(40);

        assertThat(FakeServices.calls(AI_SCORE)).hasSize(5);
        assertThat(scoreCache.count()).isEqualTo(1);
    }

    @Test
    void languageOrderAndCaseDoNotInvalidateTheEntry() {
        stubScore(80);
        scoreWith(language("Anglais", "B2"), language("Arabe", null));
        stubScore(10);

        assertThat(scoreWith(language("arabe ", null), language("ANGLAIS", "B2"))).isEqualTo(80);
        assertThat(FakeServices.calls(AI_SCORE)).hasSize(1);
    }

    @Test
    void entryFromBeforeTheLanguagesStaysValidUntilTheJobIsEdited() {
        stubScore(80);
        scoreWith();
        var row = scoreCache.findByCandidateIdAndJobId(candidateId, jobId).orElseThrow();
        row.setLanguagesFingerprint(null);
        scoreCache.save(row);
        stubScore(10);

        assertThat(scoreWith(language("Anglais", "B2"))).isEqualTo(80);
        assertThat(service.scoreFor(candidateId, jobId, parsedAt, jobUpdatedAt.plusSeconds(60), List.of(),
                List.of(language("Anglais", "B2"))).getScore()).isEqualTo(10);
        assertThat(scoreCache.findByCandidateIdAndJobId(candidateId, jobId).orElseThrow().getLanguagesFingerprint())
                .hasSize(64);
    }

    @Test
    void skillLevelsStillInvalidateTheEntry() {
        stubScore(80);
        scoreWith(language("Anglais", "B2"));
        stubScore(65);

        assertThat(service.scoreFor(candidateId, jobId, parsedAt, jobUpdatedAt,
                List.of(new CandidateSkill("Java", "EXPERT", 5), new CandidateSkill("Go", null, null)),
                List.of(language("Anglais", "B2"))).getScore()).isEqualTo(65);
    }

    @Test
    void fourCriteriaAreStoredAndReadBack() {
        FakeServices.on(AI_SCORE, 200, """
                {"score": 80, "criteria": [
                  {"label": "Compétences techniques", "weight": 0.45, "contribution": 36, "explanation": "a"},
                  {"label": "Expérience", "weight": 0.25, "contribution": 20, "explanation": "b"},
                  {"label": "Formation", "weight": 0.15, "contribution": 12, "explanation": "c"},
                  {"label": "Langues", "weight": 0.15, "contribution": 12, "explanation": "d"}]}""");

        scoreWith(language("Anglais", "B2"));
        var cached = service.scoreFor(candidateId, jobId, parsedAt, jobUpdatedAt, List.of(),
                List.of(language("Anglais", "B2")));

        assertThat(FakeServices.calls(AI_SCORE)).hasSize(1);
        assertThat(cached.getCriteria()).hasSize(4);
        assertThat(cached.getCriteria().getLast().getLabel()).isEqualTo("Langues");
    }

    @Test
    void aiFailureIs503AndNothingIsCached() {
        FakeServices.on(AI_SCORE, 500, "");

        assertThatThrownBy(() -> service.scoreFor(candidateId, jobId, parsedAt, jobUpdatedAt))
                .isInstanceOfSatisfying(ApiException.class, e -> assertThat(e.getStatus()).isEqualTo(HttpStatus.SERVICE_UNAVAILABLE));
        assertThat(scoreCache.count()).isZero();
    }

    @Test
    void emptyAiAnswerIs503() {
        FakeServices.on(AI_SCORE, 200, "");

        assertThatThrownBy(() -> service.scoreFor(candidateId, jobId, parsedAt, jobUpdatedAt))
                .isInstanceOf(ApiException.class);
    }
}

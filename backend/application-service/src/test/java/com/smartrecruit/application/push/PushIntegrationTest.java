package com.smartrecruit.application.push;

import com.smartrecruit.application.service.NotificationService;
import com.smartrecruit.application.support.ApiTestSupport;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.http.MediaType;
import org.springframework.test.context.TestPropertySource;
import org.springframework.test.context.bean.override.mockito.MockitoBean;
import org.springframework.test.web.servlet.ResultActions;

import java.util.UUID;

import static org.assertj.core.api.Assertions.assertThat;
import static org.awaitility.Awaitility.await;
import static org.mockito.ArgumentMatchers.any;
import static org.mockito.ArgumentMatchers.argThat;
import static org.mockito.ArgumentMatchers.eq;
import static org.mockito.Mockito.never;
import static org.mockito.Mockito.timeout;
import static org.mockito.Mockito.verify;
import static org.mockito.Mockito.when;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.delete;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.get;
import static org.springframework.test.web.servlet.request.MockMvcRequestBuilders.post;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.jsonPath;
import static org.springframework.test.web.servlet.result.MockMvcResultMatchers.status;

/** BE-NOTIF-03: subscriptions, and the push of each new notification. */
@TestPropertySource(properties = {
        "push.public-key=" + PushIntegrationTest.KEY,
        "push.private-key=yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw"})
class PushIntegrationTest extends ApiTestSupport {

    static final String KEY = "BP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A8";
    private static final String AUTH = "BTBZMqHH6r4Tts7J_aSIgg";
    /** A literal public address: no name to resolve, and the sender is a mock. */
    private static final String ENDPOINT = "https://8.8.8.8/push?id=1&region=";

    @Autowired
    private PushSubscriptionRepository subscriptions;
    @Autowired
    private NotificationService service;
    @MockitoBean
    private PushSender sender;

    private final UUID me = UUID.randomUUID();
    private final UUID other = UUID.randomUUID();

    @BeforeEach
    void noBrowser() {
        subscriptions.deleteAll();
        when(sender.send(any(), any())).thenReturn(true);
    }

    private ResultActions subscribe(UUID account, String endpoint, String key, String auth) throws Exception {
        return mockMvc.perform(as(post("/api/v1/notifications/push"), account, "CANDIDATE").contentType(MediaType.APPLICATION_JSON)
                .content("{\"endpoint\":\"%s\",\"p256dh\":\"%s\",\"auth\":\"%s\"}".formatted(endpoint, key, auth)));
    }

    @Test
    void aNotificationIsPushedToTheBrowsersOfItsRecipientOnly() throws Exception {
        mockMvc.perform(as(get("/api/v1/notifications/push"), me, "RECRUITER")).andExpect(status().isOk())
                .andExpect(jsonPath("$.publicKey").value(KEY));
        subscribe(me, ENDPOINT + 1, KEY, AUTH).andExpect(status().isNoContent());
        subscribe(other, ENDPOINT + 2, KEY, AUTH).andExpect(status().isNoContent());

        service.notify(me, "T", "Bonjour", "/candidate/applications");

        verify(sender, timeout(5000)).send(argThat(s -> s != null && s.getEndpoint().equals(ENDPOINT + 1)),
                eq("{\"message\":\"Bonjour\",\"link\":\"/candidate/applications\"}"));
        verify(sender, never()).send(argThat(s -> s != null && s.getEndpoint().equals(ENDPOINT + 2)), any());
    }

    @Test
    void anExpiredSubscriptionIsDeleted() throws Exception {
        subscribe(me, ENDPOINT + 1, KEY, AUTH).andExpect(status().isNoContent());
        when(sender.send(any(), any())).thenReturn(false);

        service.notify(me, "T", "Bonjour", null);

        await().until(() -> subscriptions.count() == 0);
    }

    @Test
    void aBrowserBelongsToTheLastAccountAndTheOldestLeavesAfterTen() throws Exception {
        subscribe(other, ENDPOINT + 0, KEY, AUTH);
        for (int i = 0; i <= PushService.MAX_BROWSERS; i++) {
            subscribe(me, ENDPOINT + i, KEY, AUTH).andExpect(status().isNoContent());
        }

        assertThat(subscriptions.findByUserIdOrderByCreatedAtDesc(other)).isEmpty();
        assertThat(subscriptions.findByUserIdOrderByCreatedAtDesc(me)).hasSize(10)
                .noneMatch(s -> s.getEndpoint().equals(ENDPOINT + 0));
    }

    @Test
    void anInvalidSubscriptionIsRefused() throws Exception {
        subscribe(me, "http://8.8.8.8/push", KEY, AUTH).andExpect(status().isBadRequest());
        subscribe(me, "https://127.0.0.1/push", KEY, AUTH).andExpect(status().isBadRequest());
        subscribe(me, ENDPOINT, "abc", AUTH).andExpect(status().isBadRequest());
        // Right length, but not a point of the curve.
        subscribe(me, ENDPOINT, KEY.substring(0, 80) + "AAAAAAA", AUTH).andExpect(status().isBadRequest());
        subscribe(me, ENDPOINT, KEY, "abcd").andExpect(status().isBadRequest());
        subscribe(me, "", KEY, AUTH).andExpect(status().isBadRequest());
        assertThat(subscriptions.count()).isZero();
    }

    @Test
    void theErasureOfACandidateForgetsTheirBrowsers() throws Exception {
        subscribe(me, ENDPOINT, KEY, AUTH).andExpect(status().isNoContent());

        mockMvc.perform(as(delete("/internal/v1/candidates/" + me + "/data"), UUID.randomUUID(), "SERVICE")).andExpect(status().isNoContent());

        assertThat(subscriptions.count()).isZero();
    }
}

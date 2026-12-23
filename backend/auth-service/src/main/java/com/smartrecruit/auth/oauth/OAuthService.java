package com.smartrecruit.auth.oauth;

import com.fasterxml.jackson.annotation.JsonProperty;
import com.smartrecruit.auth.config.AuthProperties;
import com.smartrecruit.auth.dto.TokenResponse;
import com.smartrecruit.auth.exception.ApiException;
import com.smartrecruit.auth.model.Role;
import com.smartrecruit.auth.oauth.OAuthProperties.Provider;
import com.smartrecruit.auth.service.Device;
import com.smartrecruit.auth.service.OAuthAccounts;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.client.JdkClientHttpRequestFactory;
import org.springframework.stereotype.Service;
import org.springframework.util.LinkedMultiValueMap;
import org.springframework.util.MultiValueMap;
import org.springframework.web.client.HttpClientErrorException;
import org.springframework.web.client.RestClient;
import org.springframework.web.client.RestClientException;
import org.springframework.web.util.UriComponentsBuilder;

import javax.crypto.Mac;
import javax.crypto.spec.SecretKeySpec;
import java.net.http.HttpClient;
import java.nio.charset.StandardCharsets;
import java.security.GeneralSecurityException;
import java.security.MessageDigest;
import java.time.Clock;
import java.time.Duration;
import java.util.Base64;
import java.util.List;
import java.util.UUID;

/**
 * BE-AUTH-07: sign-in with Google or LinkedIn, authorization code flow. The identity is read from the userinfo endpoint
 * with the token the provider has just given over TLS, so no ID token has to be verified.
 * <p>
 * The {@code state} is signed and lives ten minutes; the SPA also compares it with the one it kept, so that a link
 * received from someone else cannot sign a visitor in to another account.
 */
@Slf4j
@Service
public class OAuthService {

    private static final Duration STATE_TTL = Duration.ofMinutes(10);

    public record Authorization(String url, String state) {
    }

    private record Token(@JsonProperty("access_token") String accessToken) {
    }

    /** {@code email_verified} is a boolean at Google; LinkedIn has sent it as text too. */
    private record UserInfo(String sub, String email, @JsonProperty("email_verified") Object emailVerified) {

        boolean hasVerifiedEmail() {
            return email != null && !email.isBlank() && "true".equalsIgnoreCase(String.valueOf(emailVerified));
        }
    }

    private final OAuthProperties properties;
    private final OAuthAccounts accounts;
    private final Clock clock;
    private final byte[] stateKey;
    private final RestClient client;

    public OAuthService(OAuthProperties properties, OAuthAccounts accounts, AuthProperties auth, Clock clock) {
        this.properties = properties;
        this.accounts = accounts;
        this.clock = clock;
        this.stateKey = ("oauth-state|" + auth.jwt().secret()).getBytes(StandardCharsets.UTF_8);
        JdkClientHttpRequestFactory factory = new JdkClientHttpRequestFactory(HttpClient.newBuilder().connectTimeout(Duration.ofSeconds(5)).build());
        factory.setReadTimeout(Duration.ofSeconds(10));
        this.client = RestClient.builder().requestFactory(factory).build();
    }

    /** Providers with credentials: the others have no button. */
    public List<String> configured() {
        return properties.providers().entrySet().stream().filter(e -> e.getValue().isConfigured()).map(java.util.Map.Entry::getKey).sorted().toList();
    }

    /** @param role role of the account to create; null when signing in, an unknown email is then refused */
    public Authorization authorize(String name, Role role) {
        if (role == Role.ADMIN) {
            throw new ApiException(HttpStatus.BAD_REQUEST, "Le rôle ADMIN ne peut pas être choisi à l'inscription");
        }
        Provider provider = require(name);
        String payload = name + "|" + (role == null ? "" : role) + "|" + clock.instant().plus(STATE_TTL).getEpochSecond() + "|" + UUID.randomUUID();
        String state = encode(payload.getBytes(StandardCharsets.UTF_8)) + "." + sign(payload);
        String url = UriComponentsBuilder.fromUriString(provider.authorizationUri())
                .queryParam("response_type", "code")
                .queryParam("client_id", "{client}")
                .queryParam("redirect_uri", "{redirect}")
                .queryParam("scope", "{scope}")
                .queryParam("state", "{state}")
                .encode().buildAndExpand(provider.clientId(), redirectUri(name), "openid email", state).toUriString();
        return new Authorization(url, state);
    }

    public TokenResponse complete(String name, String code, String state, Device device) {
        Provider provider = require(name);
        Role role = roleOf(name, state);
        UserInfo user = userInfo(name, provider, code);
        if (user == null || user.sub() == null || !user.hasVerifiedEmail()) {
            throw new ApiException(HttpStatus.UNPROCESSABLE_ENTITY, "Ce compte n'a pas d'adresse e-mail vérifiée");
        }
        return accounts.signIn(name, user.sub(), user.email(), role, device);
    }

    private UserInfo userInfo(String name, Provider provider, String code) {
        MultiValueMap<String, String> form = new LinkedMultiValueMap<>();
        form.add("grant_type", "authorization_code");
        form.add("code", code);
        form.add("redirect_uri", redirectUri(name));
        form.add("client_id", provider.clientId());
        form.add("client_secret", provider.clientSecret());
        try {
            Token token = client.post().uri(provider.tokenUri()).contentType(MediaType.APPLICATION_FORM_URLENCODED).body(form).retrieve().body(Token.class);
            if (token == null || token.accessToken() == null) {
                throw new ApiException(HttpStatus.BAD_GATEWAY, "Réponse inattendue du fournisseur");
            }
            return client.get().uri(provider.userinfoUri()).headers(h -> h.setBearerAuth(token.accessToken())).retrieve().body(UserInfo.class);
        } catch (HttpClientErrorException e) {
            log.warn("Connexion {} refusée par le fournisseur : {}", name, e.getStatusCode());
            throw new ApiException(HttpStatus.BAD_REQUEST, "La connexion a expiré ou a été refusée : réessayez");
        } catch (RestClientException e) {
            log.warn("Connexion {} impossible : {}", name, e.getMessage());
            throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "Le fournisseur ne répond pas, réessayez plus tard");
        }
    }

    private Provider require(String name) {
        Provider provider = properties.providers().get(name);
        if (provider == null) {
            throw new ApiException(HttpStatus.NOT_FOUND, "Fournisseur inconnu");
        }
        if (!provider.isConfigured()) {
            throw new ApiException(HttpStatus.SERVICE_UNAVAILABLE, "Cette connexion n'est pas configurée");
        }
        return provider;
    }

    private String redirectUri(String name) {
        return properties.redirectBaseUrl() + "/oauth/callback/" + name;
    }

    /** 400 when the state was altered, is too old or belongs to another provider. */
    private Role roleOf(String name, String state) {
        try {
            String[] parts = state.split("\\.", 2);
            String payload = new String(Base64.getUrlDecoder().decode(parts[0]), StandardCharsets.UTF_8);
            String[] fields = payload.split("\\|");
            boolean valid = MessageDigest.isEqual(sign(payload).getBytes(StandardCharsets.UTF_8), parts[1].getBytes(StandardCharsets.UTF_8))
                    && fields[0].equals(name) && Long.parseLong(fields[2]) >= clock.instant().getEpochSecond();
            if (valid) {
                return fields[1].isEmpty() ? null : Role.valueOf(fields[1]);
            }
        } catch (IllegalArgumentException | ArrayIndexOutOfBoundsException e) {
            // falls through to the refusal
        }
        throw new ApiException(HttpStatus.BAD_REQUEST, "La connexion a expiré ou a été refusée : réessayez");
    }

    private String sign(String payload) {
        try {
            Mac mac = Mac.getInstance("HmacSHA256");
            mac.init(new SecretKeySpec(stateKey, "HmacSHA256"));
            return encode(mac.doFinal(payload.getBytes(StandardCharsets.UTF_8)));
        } catch (GeneralSecurityException e) {
            throw new IllegalStateException("HmacSHA256 indisponible", e);
        }
    }

    private static String encode(byte[] bytes) {
        return Base64.getUrlEncoder().withoutPadding().encodeToString(bytes);
    }
}

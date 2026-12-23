package com.smartrecruit.auth.controller;

import com.smartrecruit.auth.dto.TokenResponse;
import com.smartrecruit.auth.model.Role;
import com.smartrecruit.auth.oauth.OAuthService;
import com.smartrecruit.auth.security.RawText;
import com.smartrecruit.auth.service.Device;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.validation.Valid;
import jakarta.validation.constraints.NotBlank;
import jakarta.validation.constraints.Size;
import lombok.RequiredArgsConstructor;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;

/** BE-AUTH-07: sign-in with Google or LinkedIn, without a token. */
@RestController
@RequestMapping("/api/v1/auth/oauth")
@RequiredArgsConstructor
public class OAuthController {

    public record CallbackRequest(@NotBlank @Size(max = 2000) @RawText String code, @NotBlank @Size(max = 1000) @RawText String state) {
    }

    private final OAuthService oauth;

    @GetMapping("/providers")
    public List<String> providers() {
        return oauth.configured();
    }

    @GetMapping("/{provider}/authorization")
    public OAuthService.Authorization authorize(@PathVariable String provider, @RequestParam(required = false) Role role) {
        return oauth.authorize(provider, role);
    }

    @PostMapping("/{provider}/callback")
    public TokenResponse callback(@PathVariable String provider, @Valid @RequestBody CallbackRequest body, HttpServletRequest request) {
        return oauth.complete(provider, body.code(), body.state(), Device.of(request));
    }
}

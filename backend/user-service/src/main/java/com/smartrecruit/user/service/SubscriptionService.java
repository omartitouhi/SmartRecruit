package com.smartrecruit.user.service;

import com.smartrecruit.user.audit.AuditAction;
import com.smartrecruit.user.audit.AuditEmitter;
import com.smartrecruit.user.dto.CompanyResponse;
import com.smartrecruit.user.dto.SubscriptionDtos.ApiKeyResponse;
import com.smartrecruit.user.dto.SubscriptionDtos.KeyOwner;
import com.smartrecruit.user.exception.ApiException;
import com.smartrecruit.user.model.ApiKey;
import com.smartrecruit.user.model.Company;
import com.smartrecruit.user.repository.ApiKeyRepository;
import com.smartrecruit.user.repository.CompanyRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.Clock;
import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.UUID;

/** Plan (BE-SUB-01) and API keys (BE-API-01) of a company, both reserved to its owners. */
@Service
@RequiredArgsConstructor
public class SubscriptionService {

    private static final int MAX_KEYS = 10;
    private static final String KEY_PREFIX = "sr_";
    private static final int SHOWN = 10;

    private final CompanyRepository companies;
    private final ApiKeyRepository keys;
    private final AuditEmitter audit;
    private final Clock clock;

    /** The payment is simulated: no card, no provider, the plan changes at once. */
    @Transactional
    public CompanyResponse changePlan(UUID ownerId, UUID companyId, String plan) {
        Company company = ownedBy(ownerId, companyId);
        if (!plan.equals(company.currentPlan())) {
            company.setPlan(plan);
            company.setPlanSince(clock.instant());
            companies.saveAndFlush(company);
            audit.emit(ownerId, AuditAction.COMPANY_PLAN_CHANGED, "COMPANY", companyId);
        }
        return CompanyResponse.from(company);
    }

    @Transactional(readOnly = true)
    public List<ApiKeyResponse> keys(UUID ownerId, UUID companyId) {
        ownedBy(ownerId, companyId);
        return keys.findByCompanyIdAndRevokedAtIsNullOrderByCreatedAtDesc(companyId).stream()
                .map(key -> ApiKeyResponse.of(key, null)).toList();
    }

    @Transactional
    public ApiKeyResponse createKey(UUID ownerId, UUID companyId, String name) {
        ownedBy(ownerId, companyId);
        if (keys.countByCompanyIdAndRevokedAtIsNull(companyId) >= MAX_KEYS) {
            throw new ApiException(HttpStatus.CONFLICT, MAX_KEYS + " clés au plus : révoquez-en une");
        }
        String raw = KEY_PREFIX + InvitationTokens.generate();
        ApiKey key = keys.save(ApiKey.builder().id(UUID.randomUUID()).companyId(companyId).name(name.strip())
                .prefix(raw.substring(0, SHOWN)).keyHash(InvitationTokens.hash(raw)).createdAt(clock.instant()).build());
        audit.emit(ownerId, AuditAction.API_KEY_CREATED, "COMPANY", companyId);
        return ApiKeyResponse.of(key, raw);
    }

    @Transactional
    public void revokeKey(UUID ownerId, UUID companyId, UUID keyId) {
        ownedBy(ownerId, companyId);
        ApiKey key = keys.findByIdAndCompanyIdAndRevokedAtIsNull(keyId, companyId)
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Clé introuvable"));
        key.setRevokedAt(clock.instant());
        audit.emit(ownerId, AuditAction.API_KEY_REVOKED, "COMPANY", companyId);
    }

    /** Called by the api-gateway with the SHA-256 of the key it received; 404 when unknown or revoked. */
    @Transactional
    public KeyOwner ownerOf(String keyHash) {
        ApiKey key = keys.findByKeyHashAndRevokedAtIsNull(keyHash)
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Clé inconnue"));
        Instant now = clock.instant();
        // To the minute: a busy key does not write on every call.
        if (key.getLastUsedAt() == null || key.getLastUsedAt().isBefore(now.minus(Duration.ofMinutes(1)))) {
            key.setLastUsedAt(now);
        }
        return new KeyOwner(key.getCompanyId());
    }

    private Company ownedBy(UUID accountId, UUID companyId) {
        Company company = companies.findById(companyId)
                .orElseThrow(() -> new ApiException(HttpStatus.NOT_FOUND, "Entreprise introuvable"));
        if (!company.getMembers().contains(accountId) || !company.isOwner(accountId)) {
            throw new ApiException(HttpStatus.FORBIDDEN, "Réservé aux propriétaires de l'entreprise");
        }
        return company;
    }
}

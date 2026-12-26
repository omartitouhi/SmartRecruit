package com.smartrecruit.user.campaign;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Index;
import jakarta.persistence.Table;
import jakarta.persistence.UniqueConstraint;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.time.Instant;
import java.util.UUID;

/** A candidate who received a {@link TalentCampaign}. Erased with their account. */
@Entity
@Table(name = "campaign_recipients",
        uniqueConstraints = @UniqueConstraint(name = "uk_campaign_recipient", columnNames = {"campaignId", "candidateId"}),
        indexes = @Index(name = "idx_campaign_recipients_candidate", columnList = "candidateId"))
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class CampaignRecipient {

    public enum Reply { INTERESTED, DECLINED }

    @Id
    private UUID id;

    @Column(nullable = false)
    private UUID campaignId;

    @Column(nullable = false)
    private UUID candidateId;

    private Instant readAt;

    @Enumerated(EnumType.STRING)
    @Column(length = 20)
    private Reply reply;

    @Column(length = 1000)
    private String replyText;

    private Instant repliedAt;
}

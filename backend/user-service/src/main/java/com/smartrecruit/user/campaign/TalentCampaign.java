package com.smartrecruit.user.campaign;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Index;
import jakarta.persistence.Table;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.time.Instant;
import java.util.UUID;

/** Message a company sent to a list of its talent pool (BE-CAMP-01). Never changed once sent. */
@Entity
@Table(name = "talent_campaigns", indexes = @Index(name = "idx_talent_campaigns_company", columnList = "companyId, sentAt"))
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class TalentCampaign {

    @Id
    private UUID id;

    @Column(nullable = false)
    private UUID companyId;

    @Column(nullable = false)
    private UUID createdBy;

    /** Name of the list when the message was sent: the list may be renamed or deleted later. */
    @Column(nullable = false, length = 80)
    private String listName;

    /** Only the candidates with this tag; null for the whole list. */
    @Column(length = 40)
    private String tag;

    private UUID jobId;

    @Column(nullable = false, length = 120)
    private String subject;

    /** {@code {prenom}} is replaced when a candidate reads it. */
    @Column(nullable = false, length = 2000)
    private String message;

    @Column(nullable = false)
    private Instant sentAt;
}

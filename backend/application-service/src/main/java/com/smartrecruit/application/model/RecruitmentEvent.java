package com.smartrecruit.application.model;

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
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

import java.time.Instant;
import java.util.List;
import java.util.UUID;

/** Job dating of a company (BE-EVT-01), on site ({@code location}) or online ({@code onlineUrl}). */
@Entity
@Table(name = "recruitment_events", indexes = @Index(name = "idx_events_company", columnList = "companyId"))
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class RecruitmentEvent {

    @Id
    private UUID id;

    @Column(nullable = false)
    private UUID companyId;

    /** Copied at creation, to list the events without asking user-service. */
    @Column(length = 255)
    private String companyName;

    @Column(nullable = false, length = 150)
    private String title;

    @Column(length = 3000)
    private String description;

    @Column(nullable = false)
    private Instant startsAt;

    @Column(length = 255)
    private String location;

    @Column(length = 500)
    private String onlineUrl;

    private int capacity;

    /** Offers of the company presented at the event. */
    @JdbcTypeCode(SqlTypes.JSON)
    private List<UUID> jobIds;

    private Instant createdAt;

    private Instant cancelledAt;
}

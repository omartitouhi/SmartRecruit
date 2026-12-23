package com.smartrecruit.user.model;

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

/** List of candidates kept by a company for its future offers, shared by its members (BE-COMP-07). */
@Entity
@Table(name = "talent_lists", indexes = @Index(name = "idx_talent_lists_company", columnList = "companyId"))
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class TalentList {

    @Id
    private UUID id;

    @Column(nullable = false)
    private UUID companyId;

    @Column(nullable = false, length = 80)
    private String name;

    private Instant createdAt;
}

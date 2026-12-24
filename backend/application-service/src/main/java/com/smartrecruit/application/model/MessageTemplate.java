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

import java.time.Instant;
import java.util.UUID;

/** Message a company reuses (BE-COMP-04); {@code {prenom}} and {@code {offre}} are replaced when it is used. */
@Entity
@Table(name = "message_templates", indexes = @Index(name = "idx_message_templates_company", columnList = "companyId"))
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class MessageTemplate {

    @Id
    private UUID id;

    private UUID companyId;

    @Column(length = 100)
    private String name;

    @Column(length = 2000)
    private String content;

    private Instant updatedAt;
}

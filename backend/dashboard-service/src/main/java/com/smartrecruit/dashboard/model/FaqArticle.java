package com.smartrecruit.dashboard.model;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.time.Instant;
import java.util.UUID;

/** Help article written by an admin (BE-SUP-01). */
@Entity
@Table(name = "faq_articles")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class FaqArticle {

    @Id
    private UUID id;

    @Column(nullable = false, length = 200)
    private String question;

    @Column(nullable = false, length = 5000)
    private String answer;

    private Instant updatedAt;
}

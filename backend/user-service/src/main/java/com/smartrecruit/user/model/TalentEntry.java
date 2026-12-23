package com.smartrecruit.user.model;

import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Index;
import jakarta.persistence.Table;
import jakarta.persistence.UniqueConstraint;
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

/** A candidate in a {@link TalentList}, with the tags of the recruiters. Removed as soon as the candidate opts out. */
@Entity
@Table(name = "talent_entries",
        uniqueConstraints = @UniqueConstraint(name = "uk_talent_entry", columnNames = {"listId", "candidateId"}),
        indexes = @Index(name = "idx_talent_entries_candidate", columnList = "candidateId"))
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class TalentEntry {

    @Id
    private UUID id;

    private UUID listId;

    private UUID candidateId;

    @JdbcTypeCode(SqlTypes.JSON)
    private List<String> tags;

    private Instant addedAt;
}

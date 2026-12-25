package com.smartrecruit.application.tracker;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.EnumType;
import jakarta.persistence.Enumerated;
import jakarta.persistence.Id;
import jakarta.persistence.Index;
import jakarta.persistence.Table;
import jakarta.persistence.Version;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

import java.time.Instant;
import java.time.LocalDate;
import java.util.List;
import java.util.UUID;

/** Offer of another site the candidate follows by themselves (BE-TRACK-01). No company or recruiter ever reads it. */
@Entity
@Table(name = "tracked_applications", indexes = {
        @Index(name = "ix_tracked_applications_candidate", columnList = "candidateId"),
        @Index(name = "ix_tracked_applications_reminder", columnList = "nextReminderAt")})
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class TrackedApplication {

    /** The candidate sets it by hand, in any order: the other site tells us nothing. */
    public enum Status { TO_APPLY, APPLIED, INTERVIEW, OFFER, ACCEPTED, REJECTED, WITHDRAWN }

    public enum ContractType { CDI, CDD, STAGE, ALTERNANCE, FREELANCE }

    public enum WorkMode { ON_SITE, HYBRID, REMOTE }

    public enum EventType { INTERVIEW, FOLLOW_UP, OTHER }

    public record StatusChange(Status status, Instant changedAt) {
    }

    public record Note(UUID id, String text, Instant createdAt, Instant updatedAt) {
    }

    /**
     * Date of the calendar: an interview, a reminder to follow up, or anything else.
     *
     * @param remindBefore minutes before the start (0: at the start) when the candidate is reminded; null: never
     */
    public record Event(UUID id, EventType type, String title, Instant startsAt, int durationMinutes, String location,
                        Integer remindBefore) {
    }

    /** CV of the profile, presented for this offer: the experience and the education stay those of the profile. */
    public record AdaptedCv(String template, String headline, String about, List<String> skills) {
    }

    /**
     * What the employer proposes, as the candidate noted it. Null: not said.
     *
     * @param monthlySalary  net, in dinars
     * @param yearlyBonus    net, in dinars
     * @param commuteMinutes one way
     */
    public record ReceivedOffer(Integer monthlySalary, Integer yearlyBonus, Integer remoteDays, Integer commuteMinutes,
                                Integer leaveDays, LocalDate startOn, LocalDate answerBy, String benefits) {
    }

    public record Contact(UUID id, String name, String role, String email, String phone) {
    }

    public enum DocumentType { CV, COVER_LETTER, OTHER }

    /** @param text letter as it was sent; null for a file, whose content is stored apart */
    public record SentDocument(UUID id, DocumentType type, String name, String contentType, String text, Instant addedAt) {
    }

    @Id
    private UUID id;

    /** Notes and dates are rewritten as a whole: two changes at once must not lose one. */
    @Version
    private long lockVersion;

    @Column(nullable = false)
    private UUID candidateId;

    @Column(nullable = false, length = 200)
    private String title;

    @Column(length = 200)
    private String company;

    @Column(length = 200)
    private String location;

    @Enumerated(EnumType.STRING)
    @Column(length = 20)
    private ContractType contractType;

    @Enumerated(EnumType.STRING)
    @Column(length = 20)
    private WorkMode workMode;

    /** As written in the offer: currencies and periods vary from site to site. */
    @Column(length = 120)
    private String salary;

    /** Name of the site, « LinkedIn ». */
    @Column(length = 80)
    private String source;

    @Column(length = 2000)
    private String url;

    @Column(columnDefinition = "text")
    private String description;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(nullable = false)
    private List<String> skills;

    private LocalDate deadline;

    @Enumerated(EnumType.STRING)
    @Column(nullable = false, length = 20)
    private Status status;

    private LocalDate appliedOn;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(nullable = false)
    private List<StatusChange> statusHistory;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(nullable = false)
    private List<Note> notes;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(nullable = false)
    private List<Event> events;

    /** Next message to the candidate (BE-TRACK-04), worked out again at each change. */
    private Instant nextReminderAt;

    @Column(columnDefinition = "text")
    private String coverLetter;

    @JdbcTypeCode(SqlTypes.JSON)
    private AdaptedCv adaptedCv;

    @JdbcTypeCode(SqlTypes.JSON)
    private ReceivedOffer receivedOffer;

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(nullable = false)
    @Builder.Default
    private List<Contact> contacts = List.of();

    @JdbcTypeCode(SqlTypes.JSON)
    @Column(nullable = false)
    @Builder.Default
    private List<SentDocument> documents = List.of();

    @Column(nullable = false)
    private Instant createdAt;

    @Column(nullable = false)
    private Instant updatedAt;
}

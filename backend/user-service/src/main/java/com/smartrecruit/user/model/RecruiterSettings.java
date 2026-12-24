package com.smartrecruit.user.model;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;
import org.hibernate.annotations.JdbcTypeCode;
import org.hibernate.type.SqlTypes;

import java.util.List;
import java.util.UUID;

/**
 * Working habits of a recruiter: signature and weekly availability (BE-COMP-09), notifications, language and
 * time zone (BE-COMP-10). Private to the recruiter, unlike {@link RecruiterProfile}. {@code id} is the account id.
 */
@Entity
@Table(name = "recruiter_settings")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class RecruiterSettings {

    /** {@code day}: 1 (Monday) to 7; times as {@code HH:mm} in the recruiter's time zone. */
    public record WeeklySlot(int day, String start, String end) {
    }

    @Id
    private UUID id;

    @Column(length = 500)
    private String signature;

    @JdbcTypeCode(SqlTypes.JSON)
    private List<WeeklySlot> availability;

    /** Notification types the recruiter turned off, by channel. */
    @JdbcTypeCode(SqlTypes.JSON)
    private List<String> mutedInApp;

    @JdbcTypeCode(SqlTypes.JSON)
    private List<String> mutedEmail;

    @Column(length = 5)
    private String language;

    @Column(length = 60)
    private String timeZone;
}

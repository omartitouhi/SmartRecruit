package com.smartrecruit.dashboard.control;

import jakarta.persistence.Column;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.Table;
import lombok.AllArgsConstructor;
import lombok.Getter;
import lombok.NoArgsConstructor;

import java.time.Instant;

/** BE-CTRL-01: state chosen by an admin; a feature without a row follows the configuration of the gateway. */
@Entity
@Table(name = "feature_switches")
@Getter
@NoArgsConstructor
@AllArgsConstructor
public class FeatureSwitch {

    /** Key of a {@link Feature}. */
    @Id
    @Column(length = 40)
    private String feature;

    @Column(nullable = false)
    private boolean enabled;

    @Column(nullable = false)
    private Instant updatedAt;
}

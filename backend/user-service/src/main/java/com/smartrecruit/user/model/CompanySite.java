package com.smartrecruit.user.model;

import jakarta.persistence.Column;
import jakarta.persistence.Embeddable;
import lombok.AllArgsConstructor;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.util.UUID;

/** Place where a company works (BE-COMP-13); an offer may refer to it by its id. */
@Embeddable
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
public class CompanySite {

    @Column(name = "site_id", nullable = false)
    private UUID id;

    @Column(nullable = false, length = 100)
    private String name;

    /** Together with the city it fills the 255 characters of an offer's location. */
    @Column(nullable = false, length = 150)
    private String address;

    @Column(nullable = false, length = 100)
    private String city;
}

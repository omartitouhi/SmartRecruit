package com.smartrecruit.user.model;

import org.hibernate.annotations.BatchSize;
import jakarta.persistence.CollectionTable;
import jakarta.persistence.Column;
import jakarta.persistence.ElementCollection;
import jakarta.persistence.Entity;
import jakarta.persistence.Id;
import jakarta.persistence.JoinColumn;
import jakarta.persistence.MapKeyColumn;
import jakarta.persistence.OrderColumn;
import jakarta.persistence.PrePersist;
import jakarta.persistence.Table;
import lombok.AllArgsConstructor;
import lombok.Builder;
import lombok.Getter;
import lombok.NoArgsConstructor;
import lombok.Setter;

import java.time.Instant;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;
import java.util.UUID;

/**
 * Field-for-field match of the {@code Company} entity in {@code DATA_MODEL.md} (§3.2).
 */
@Entity
@Table(name = "companies")
@Getter
@Setter
@NoArgsConstructor
@AllArgsConstructor
@Builder
public class Company {

    @Id
    private UUID id;

    @Column(length = 150)
    private String name;

    /** Address of the career site, {@code /careers/<slug>} (BE-COMP-17). */
    @Column(length = 40, unique = true, nullable = false)
    private String slug;

    @Column(length = 100)
    private String sector;

    @Column(length = 5000)
    private String description;

    @Column(length = 500)
    private String logoUrl;

    /** Wide image shown on the company page and on its offers without a cover (BE-COMP-14), optional. */
    @Column(length = 500)
    private String bannerUrl;

    /** What the company offers (BE-COMP-14), unique ignoring case; inherited by its offers that list none. */
    @ElementCollection
    @BatchSize(size = 50)
    @CollectionTable(name = "company_benefits", joinColumns = @JoinColumn(name = "company_id"))
    @OrderColumn(name = "sort_order")
    @Column(name = "benefit", length = 60)
    @Builder.Default
    private List<String> benefits = new ArrayList<>();

    /** Employer brand (BE-COMP-11), both optional; the colour is {@code #rrggbb}. */
    @Column(length = 150)
    private String tagline;

    @Column(length = 7)
    private String brandColor;

    /** Key facts (BE-COMP-12), all optional; the size is one of the ranges of {@code CompanyPatchRequest.SIZES}. */
    @Column(name = "company_size", length = 10)
    private String size;

    private Integer foundedYear;

    @Column(length = 300)
    private String website;

    /** https address by network, e.g. {@code linkedin}. */
    @ElementCollection
    @CollectionTable(name = "company_social_links", joinColumns = @JoinColumn(name = "company_id"))
    @MapKeyColumn(name = "network", length = 20)
    @Column(name = "url", length = 300)
    @Builder.Default
    private Map<String, String> socialLinks = new HashMap<>();

    /** Places the offers of the company can refer to (BE-COMP-13). */
    @ElementCollection
    @CollectionTable(name = "company_sites", joinColumns = @JoinColumn(name = "company_id"))
    @OrderColumn(name = "sort_order")
    @Builder.Default
    private List<CompanySite> sites = new ArrayList<>();

    /** Ids of the {@link CompanyPhoto}s in the order chosen by the recruiters (BE-COMP-15). */
    @ElementCollection
    @CollectionTable(name = "company_photo_order", joinColumns = @JoinColumn(name = "company_id"))
    @OrderColumn(name = "sort_order")
    @Column(name = "photo_id")
    @Builder.Default
    private List<UUID> photoIds = new ArrayList<>();

    /** YouTube or Vimeo address (BE-COMP-15). */
    @Column(length = 300)
    private String videoUrl;

    /** What matters to the company (BE-COMP-15); exposed as {@code values}, a reserved word in SQL. */
    @ElementCollection
    @CollectionTable(name = "company_core_values", joinColumns = @JoinColumn(name = "company_id"))
    @OrderColumn(name = "sort_order")
    @Column(name = "label", length = 100)
    @Builder.Default
    private List<String> coreValues = new ArrayList<>();

    @ElementCollection
    @CollectionTable(name = "company_testimonials", joinColumns = @JoinColumn(name = "company_id"))
    @OrderColumn(name = "sort_order")
    @Builder.Default
    private List<CompanyTestimonial> testimonials = new ArrayList<>();

    /** Stack of the company (BE-COMP-16), spelled like the skills catalogue of ai-service. */
    @ElementCollection
    @CollectionTable(name = "company_technologies", joinColumns = @JoinColumn(name = "company_id"))
    @OrderColumn(name = "sort_order")
    @Column(name = "technology", length = 60)
    @Builder.Default
    private List<String> technologies = new ArrayList<>();

    /**
     * accountId des recruteurs rattachés (cf. DATA_MODEL.md §3.2). Unique : dans le MVP un recruteur
     * n'appartient qu'à une entreprise, et la base le garantit même en cas de requêtes concurrentes.
     */
    @ElementCollection
    @CollectionTable(name = "company_members", joinColumns = @JoinColumn(name = "company_id"))
    @Column(name = "members", unique = true)
    @Builder.Default
    private List<UUID> members = new ArrayList<>();

    /**
     * Members with the OWNER role (BE-COMP-05), the others being MEMBER. Empty on companies created before the
     * roles, or once their last owner erased their account: every member is then an owner ({@link #isOwner}).
     */
    @ElementCollection
    @CollectionTable(name = "company_owners", joinColumns = @JoinColumn(name = "company_id"))
    @Column(name = "account_id")
    @Builder.Default
    private Set<UUID> owners = new HashSet<>();

    /** BE-JOB-15: the offers of a MEMBER wait for an owner before they are published; null read as false. */
    private Boolean jobApprovalRequired;

    /** BE-SUB-01: subscription, null read as {@link #FREE}. Text rather than an enum: other plans may come. */
    @Column(name = "subscription_plan", length = 20)
    private String plan;

    private Instant planSince;

    /** The service gives an address made from the name; this one only guarantees that there is always one. */
    @PrePersist
    void ensureSlug() {
        if (slug == null) {
            slug = "entreprise-" + id.toString().substring(0, 8);
        }
    }

    public static final String FREE = "FREE";

    public String currentPlan() {
        return plan == null ? FREE : plan;
    }

    public boolean isOwner(UUID accountId) {
        return owners.isEmpty() ? members.contains(accountId) : owners.contains(accountId);
    }

    /** To call before changing a role or the members, so that "every member is an owner" does not reach newcomers. */
    public void nameOwners() {
        if (owners.isEmpty()) {
            owners.addAll(members);
        }
    }
}

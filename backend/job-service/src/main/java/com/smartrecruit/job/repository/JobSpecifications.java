package com.smartrecruit.job.repository;

import com.smartrecruit.job.model.ContractType;
import com.smartrecruit.job.model.ExperienceLevel;
import com.smartrecruit.job.model.Job;
import com.smartrecruit.job.model.JobSkill;
import com.smartrecruit.job.model.JobStatus;
import com.smartrecruit.job.model.WorkMode;
import jakarta.persistence.criteria.CriteriaBuilder;
import jakarta.persistence.criteria.Expression;
import jakarta.persistence.criteria.Join;
import jakarta.persistence.criteria.Root;
import jakarta.persistence.criteria.Subquery;
import org.springframework.data.jpa.domain.Specification;

import java.util.Collection;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import java.util.function.Function;

/**
 * Filters of the offer search (BE-JOB-04). Text matches are case-insensitive "contains" and the
 * user's text is escaped so {@code %} and {@code _} are matched literally.
 */
public final class JobSpecifications {

    private static final char ESCAPE = '\\';

    private JobSpecifications() {
    }

    public static Specification<Job> hasStatus(JobStatus status) {
        return (root, query, cb) -> cb.equal(root.get("status"), status);
    }

    public static Specification<Job> ownedBy(UUID companyId) {
        return (root, query, cb) -> cb.equal(root.get("companyId"), companyId);
    }

    public static Specification<Job> hasContractType(ContractType contractType) {
        return (root, query, cb) -> cb.equal(root.get("contractType"), contractType);
    }

    public static Specification<Job> hasExperienceLevel(ExperienceLevel experienceLevel) {
        return (root, query, cb) -> cb.equal(root.get("experienceLevel"), experienceLevel);
    }

    /** EXT-JOB-01: rows created before the field have no work mode and count as ON_SITE. */
    public static Specification<Job> hasWorkMode(WorkMode workMode) {
        return (root, query, cb) -> workMode == WorkMode.ON_SITE
                ? cb.or(cb.equal(root.get("workMode"), workMode), cb.isNull(root.get("workMode")))
                : cb.equal(root.get("workMode"), workMode);
    }

    /**
     * EXT-JOB-01: the offer may pay at least {@code minSalary}: its maximum reaches it or, without a
     * maximum, its minimum does. Offers without any salary are excluded.
     */
    public static Specification<Job> paysAtLeast(int minSalary) {
        return (root, query, cb) -> cb.or(
                cb.greaterThanOrEqualTo(root.get("salaryMax"), minSalary),
                cb.and(cb.isNull(root.get("salaryMax")), cb.greaterThanOrEqualTo(root.get("salaryMin"), minSalary)));
    }

    /** Title or description contains the keyword. */
    public static Specification<Job> mentions(String keyword) {
        return (root, query, cb) -> {
            String pattern = contains(keyword);
            return cb.or(
                    cb.like(cb.lower(root.get("title")), pattern, ESCAPE),
                    cb.like(cb.lower(root.get("description")), pattern, ESCAPE));
        };
    }

    /** BE-OPS-15: the offers found by the search index. */
    public static Specification<Job> isOneOf(Collection<UUID> ids) {
        return (root, query, cb) -> ids.isEmpty() ? cb.disjunction() : root.get("id").in(ids);
    }

    public static Specification<Job> locatedIn(String location) {
        return (root, query, cb) -> cb.like(cb.lower(root.get("location")), contains(location), ESCAPE);
    }

    /** The offer requires at least one of the skills (case-insensitive). */
    public static Specification<Job> requiresAnyOf(Collection<String> skills) {
        return (root, query, cb) -> {
            Subquery<UUID> matching = query.subquery(UUID.class);
            Root<Job> job = matching.from(Job.class);
            Join<Job, JobSkill> skill = job.join("requiredSkills");
            Expression<String> lowered = cb.lower(skill.get("name"));
            matching.select(job.get("id")).where(lowered.in(skills.stream().map(s -> s.toLowerCase(Locale.ROOT)).toList()));
            return root.get("id").in(matching);
        };
    }

    /** BE-JOB-19: the offer asks for the language, whatever the level. */
    public static Specification<Job> requiresLanguage(String language) {
        return hasElement("requiredLanguages", element -> element.get("language"), language);
    }

    /** BE-JOB-22; a category that does not exist matches nothing. */
    public static Specification<Job> inCategory(String category) {
        return (root, query, cb) -> cb.equal(cb.lower(root.get("category")), normalized(category));
    }

    /** BE-JOB-22. */
    public static Specification<Job> isTagged(String tag) {
        return JobSpecifications.<String>hasElement("tags", element -> element.as(String.class), tag);
    }

    /**
     * BE-JOB-23: the offer lists the benefit or, listing none, belongs to a company that offers it.
     *
     * @param companies companies offering the benefit, empty when unknown
     */
    public static Specification<Job> offersBenefit(String benefit, Collection<UUID> companies) {
        Specification<Job> own = JobSpecifications.<String>hasElement("benefits", element -> element.as(String.class), benefit);
        if (companies.isEmpty()) {
            return own;
        }
        return own.or((root, query, cb) -> cb.and(
                cb.isEmpty(root.<List<String>>get("benefits")), root.get("companyId").in(companies)));
    }

    /** One element of the collection {@code attribute} equals {@code value}, ignoring case and outer spaces. */
    private static <E> Specification<Job> hasElement(String attribute, Function<Join<Job, E>, Expression<String>> text,
                                                     String value) {
        return (root, query, cb) -> {
            Subquery<UUID> matching = query.subquery(UUID.class);
            Root<Job> job = matching.from(Job.class);
            Join<Job, E> element = job.join(attribute);
            matching.select(job.get("id")).where(cb.equal(cb.lower(text.apply(element)), normalized(value)));
            return root.get("id").in(matching);
        };
    }

    private static String normalized(String value) {
        return value.strip().toLowerCase(Locale.ROOT);
    }

    private static String contains(String text) {
        String escaped = text.toLowerCase(Locale.ROOT).strip()
                .replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_");
        return "%" + escaped + "%";
    }
}

package com.smartrecruit.application.model;

import java.util.List;
import java.util.UUID;

/**
 * Step of the hiring pipeline of a company or an offer (BE-PIPE-01), kept as JSON.
 *
 * @param phase        IN_REVIEW or INTERVIEW: the status of the applications in this stage, the only one the candidate sees
 * @param criteria     labels scored 1..5 after an interview of this stage; empty for the default grid (BE-INT-03)
 * @param interviewers recruiters told when a candidate enters the stage
 */
public record PipelineStage(UUID id, String name, ApplicationStatus phase, List<String> criteria, List<UUID> interviewers) {

    public PipelineStage {
        criteria = criteria == null ? List.of() : List.copyOf(criteria);
        interviewers = interviewers == null ? List.of() : List.copyOf(interviewers);
    }
}

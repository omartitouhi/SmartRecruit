package com.smartrecruit.dashboard.service;

import com.smartrecruit.dashboard.client.JobServiceClient;
import com.smartrecruit.dashboard.client.Upstream;
import com.smartrecruit.dashboard.dto.AuditEventRequest;
import lombok.RequiredArgsConstructor;
import org.springframework.stereotype.Service;

import java.util.List;
import java.util.Map;
import java.util.UUID;

/** BE-ADMIN-02 — job moderation, performed by job-service and audited here. */
@Service
@RequiredArgsConstructor
public class AdminJobService {

    private final JobServiceClient jobClient;
    private final AuditLogService auditLogService;

    public List<Map<String, Object>> reports() {
        return Upstream.call(jobClient::reports);
    }

    /** BE-ADMIN-04: closes the reports of an offer that respects the rules. Moderating it closes them too. */
    public void dismissReports(UUID actorId, UUID jobId) {
        Upstream.call(() -> {
            jobClient.dismissReports(jobId);
            return true;
        });
        auditLogService.record(new AuditEventRequest(actorId, "JOB_REPORTS_DISMISSED", "JOB", jobId));
    }

    public Map<String, Object> moderate(UUID actorId, UUID jobId, String reason) {
        Map<String, Object> job = Upstream.call(() -> jobClient.moderate(jobId, reason));
        auditLogService.record(new AuditEventRequest(actorId, "JOB_MODERATED", "JOB", jobId));
        return job;
    }
}

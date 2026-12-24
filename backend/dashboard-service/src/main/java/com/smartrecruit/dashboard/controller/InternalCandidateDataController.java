package com.smartrecruit.dashboard.controller;

import com.smartrecruit.dashboard.dto.SupportDtos.Request;
import com.smartrecruit.dashboard.service.SupportService;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.Map;
import java.util.UUID;

/** Support requests of a candidate, exported (BE-USER-05) and erased (BE-SEC-02) by user-service. Not routed by the api-gateway. */
@RestController
@RequestMapping("/internal/v1/candidates/{id}")
@PreAuthorize("hasRole('SERVICE')")
@RequiredArgsConstructor
public class InternalCandidateDataController {

    private final SupportService support;

    @GetMapping("/export")
    public Map<String, List<Request>> export(@PathVariable UUID id) {
        return Map.of("supportRequests", support.ofAuthor(id));
    }

    @DeleteMapping("/data")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    public void erase(@PathVariable UUID id) {
        support.eraseAuthor(id);
    }
}

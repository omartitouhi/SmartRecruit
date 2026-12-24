package com.smartrecruit.application.controller;

import com.smartrecruit.application.dto.MessageDtos.MessageRequest;
import com.smartrecruit.application.dto.MessageDtos.MessageResponse;
import com.smartrecruit.application.dto.MessageDtos.TemplateRequest;
import com.smartrecruit.application.dto.MessageDtos.TemplateResponse;
import com.smartrecruit.application.dto.MessageDtos.ThreadResponse;
import com.smartrecruit.application.security.AuthenticatedUser;
import com.smartrecruit.application.service.ApplicationMessageService;
import com.smartrecruit.application.service.MessageTemplateService;
import jakarta.validation.Valid;
import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.web.bind.annotation.DeleteMapping;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.ResponseStatus;
import org.springframework.web.bind.annotation.RestController;

import java.util.List;
import java.util.UUID;

/** Messages of an application (BE-MSG-01) and message templates of the company (BE-COMP-04). */
@RestController
@RequestMapping("/api/v1/applications")
@RequiredArgsConstructor
public class MessageController {

    private final ApplicationMessageService messages;
    private final MessageTemplateService templates;

    @GetMapping("/{id}/messages")
    @PreAuthorize("hasAnyRole('CANDIDATE', 'RECRUITER')")
    public ThreadResponse thread(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id) {
        return messages.thread(user, id);
    }

    @PostMapping("/{id}/messages")
    @ResponseStatus(HttpStatus.CREATED)
    @PreAuthorize("hasAnyRole('CANDIDATE', 'RECRUITER')")
    public MessageResponse send(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID id,
                                @Valid @RequestBody MessageRequest request) {
        return messages.send(user, id, request.content());
    }

    @GetMapping("/message-templates")
    @PreAuthorize("hasRole('RECRUITER')")
    public List<TemplateResponse> templates(@AuthenticationPrincipal AuthenticatedUser user) {
        return templates.list(user.id()).stream().map(TemplateResponse::from).toList();
    }

    @PostMapping("/message-templates")
    @ResponseStatus(HttpStatus.CREATED)
    @PreAuthorize("hasRole('RECRUITER')")
    public TemplateResponse createTemplate(@AuthenticationPrincipal AuthenticatedUser user,
                                           @Valid @RequestBody TemplateRequest request) {
        return TemplateResponse.from(templates.create(user.id(), request));
    }

    @PutMapping("/message-templates/{templateId}")
    @PreAuthorize("hasRole('RECRUITER')")
    public TemplateResponse updateTemplate(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID templateId,
                                           @Valid @RequestBody TemplateRequest request) {
        return TemplateResponse.from(templates.update(user.id(), templateId, request));
    }

    @DeleteMapping("/message-templates/{templateId}")
    @ResponseStatus(HttpStatus.NO_CONTENT)
    @PreAuthorize("hasRole('RECRUITER')")
    public void deleteTemplate(@AuthenticationPrincipal AuthenticatedUser user, @PathVariable UUID templateId) {
        templates.delete(user.id(), templateId);
    }
}

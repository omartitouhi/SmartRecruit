package com.smartrecruit.gateway.security;

import jakarta.servlet.FilterChain;
import jakarta.servlet.ReadListener;
import jakarta.servlet.ServletException;
import jakarta.servlet.ServletInputStream;
import jakarta.servlet.http.HttpServletRequest;
import jakarta.servlet.http.HttpServletRequestWrapper;
import jakarta.servlet.http.HttpServletResponse;
import org.springframework.core.Ordered;
import org.springframework.core.annotation.Order;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.web.filter.OncePerRequestFilter;
import tools.jackson.databind.ObjectMapper;

import java.io.BufferedReader;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStreamReader;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import java.util.Set;
import java.util.UUID;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Deny-by-default authorization for {@code /api/v1/ai/**}: the ai-service does no auth itself and
 * backend services reach it directly on the internal network, so only a few read endpoints are exposed.
 * RECRUITER and ADMIN may read any candidate's data; a CANDIDATE only their own. Interview questions
 * (AI-INT-01) and application summaries (AI-APP-02) are for recruiters only.
 */
@Component
@Order(Ordered.HIGHEST_PRECEDENCE + 20)
public class AiAccessFilter extends OncePerRequestFilter {

    private static final String UUID_RE = "([0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})";
    /** GET endpoints where group 1 is the candidate id. */
    private static final Pattern[] CANDIDATE_READS = {
            Pattern.compile("/api/v1/ai/skill-gap/candidates/" + UUID_RE + "/jobs/" + UUID_RE + "(?:/plan)?"),
            Pattern.compile("/api/v1/ai/recommendation/candidates/" + UUID_RE + "/jobs"),
            Pattern.compile("/api/v1/ai/cv-parsing/candidates/" + UUID_RE)
    };
    private static final String MATCHING_SCORE = "/api/v1/ai/matching/score";
    /** POST endpoints of the recruiters: AI-INT-01, AI-APP-02, offer assistant AI-JOB-02 to 04, copilot AI-COPILOT-01. */
    private static final Set<String> RECRUITER_POSTS = Set.of("/api/v1/ai/interview/questions", "/api/v1/ai/applications/summary",
            "/api/v1/ai/job-analysis/draft", "/api/v1/ai/job-analysis/bias", "/api/v1/ai/job-analysis/attractiveness",
            "/api/v1/ai/copilot/chat");
    /** AI-COPILOT-01: tells a recruiter whether an LLM is configured. */
    private static final String COPILOT_STATUS = "/api/v1/ai/copilot/status";
    /** AI-USAGE-01: calls and cost of the LLM, for the admins. */
    private static final String USAGE = "/api/v1/ai/usage";
    /** AI-JOB-05: aggregated over the offers, no personal data: any signed-in user. */
    private static final String SALARY_ESTIMATE = "/api/v1/ai/salary/estimate";
    /** AI-INT-02, AI-CHAT-01: candidates only; the ai-service reads their id from the identity header, not from the body. */
    private static final Set<String> CANDIDATE_POSTS = Set.of("/api/v1/ai/interview/practice",
            "/api/v1/ai/interview/practice/feedback", "/api/v1/ai/assistant/chat",
            "/api/v1/ai/interview/practice/video/transcribe", "/api/v1/ai/interview/practice/video/answer",
            "/api/v1/ai/interview/practice/next", "/api/v1/ai/interview/practice/reports",
            // AI-TRACK-01: sorts an offer of another site into fields.
            "/api/v1/ai/external-jobs/read");
    /** AI-INT-04: saved practice reports, private to the candidate, whom the ai-service reads from the identity header. */
    private static final Pattern PRACTICE_REPORTS = Pattern.compile("/api/v1/ai/interview/practice/reports(/" + UUID_RE + ")?");
    /** AI-CAREER-01: career path of the candidate, whom the ai-service reads from the identity header. */
    private static final Pattern CAREER_PATH = Pattern.compile("(?:GET /api/v1/ai/career-path(?:/targets)?|PUT /api/v1/ai/career-path(?:/steps)?|DELETE /api/v1/ai/career-path)");
    /** AI-IMPORT-01: CVs a company imported; the ai-service reads the company with the identity of the recruiter. */
    private static final Pattern CV_IMPORTS = Pattern.compile("(?:GET|POST) /api/v1/ai/cv-imports|(?:PUT|DELETE) /api/v1/ai/cv-imports/" + UUID_RE);
    /** AI-TRACK-03 to 08: help with an offer the candidate tracks; its owner is checked by application-service. */
    private static final Pattern TRACKED_OFFER = Pattern.compile("/api/v1/ai/external-jobs/" + UUID_RE + "/(?:match|cover-letter|cv|message|warnings|negotiation)");
    /** AI-INT-03: tells a candidate whether the video practice is installed. */
    private static final String VIDEO_PRACTICE_STATUS = "/api/v1/ai/interview/practice/video/status";
    /** AI-APP-01: a candidate, for themselves only. */
    private static final String COVER_LETTER = "/api/v1/ai/cover-letter";
    private static final int MAX_BODY_BYTES = 4096;

    private final ObjectMapper mapper = new ObjectMapper();

    @Override
    protected boolean shouldNotFilter(HttpServletRequest request) {
        return !request.getRequestURI().startsWith("/api/v1/ai");
    }

    @Override
    protected void doFilterInternal(HttpServletRequest request, HttpServletResponse response, FilterChain chain)
            throws ServletException, IOException {
        String uri = request.getRequestURI();
        String role = request.getHeader(InternalIdentityHeaders.USER_ROLE);
        String userId = request.getHeader(InternalIdentityHeaders.USER_ID);
        boolean privileged = "RECRUITER".equals(role) || "ADMIN".equals(role);
        if (!privileged && !"CANDIDATE".equals(role)) {
            deny(request, response, "Accès refusé : endpoint réservé aux services internes");
            return;
        }

        Matcher report = PRACTICE_REPORTS.matcher(uri);
        if (report.matches() && ("GET".equals(request.getMethod()) || "DELETE".equals(request.getMethod()) && report.group(1) != null)
                || CAREER_PATH.matcher(request.getMethod() + " " + uri).matches()) {
            if ("CANDIDATE".equals(role)) {
                chain.doFilter(request, response);
            } else {
                deny(request, response, "Accès refusé : réservé aux candidats");
            }
            return;
        }

        if (CV_IMPORTS.matcher(request.getMethod() + " " + uri).matches()) {
            if ("RECRUITER".equals(role)) {
                chain.doFilter(request, response);
            } else {
                deny(request, response, "Accès refusé : réservé aux recruteurs");
            }
            return;
        }

        if ("GET".equals(request.getMethod())) {
            if (VIDEO_PRACTICE_STATUS.equals(uri) && "CANDIDATE".equals(role)
                    || COPILOT_STATUS.equals(uri) && "RECRUITER".equals(role)
                    || USAGE.equals(uri) && "ADMIN".equals(role)) {
                chain.doFilter(request, response);
                return;
            }
            for (Pattern pattern : CANDIDATE_READS) {
                Matcher matcher = pattern.matcher(uri);
                if (matcher.matches()) {
                    if (privileged || matcher.group(1).equalsIgnoreCase(userId)) {
                        chain.doFilter(request, response);
                    } else {
                        deny(request, response, "Accès refusé : ces données appartiennent à un autre candidat");
                    }
                    return;
                }
            }
        } else if ("POST".equals(request.getMethod()) && SALARY_ESTIMATE.equals(uri)) {
            chain.doFilter(request, response);
            return;
        } else if ("POST".equals(request.getMethod()) && (CANDIDATE_POSTS.contains(uri) || TRACKED_OFFER.matcher(uri).matches())) {
            if ("CANDIDATE".equals(role)) {
                chain.doFilter(request, response);
            } else {
                deny(request, response, "Accès refusé : réservé aux candidats");
            }
            return;
        } else if ("POST".equals(request.getMethod()) && RECRUITER_POSTS.contains(uri)) {
            if ("RECRUITER".equals(role)) {
                chain.doFilter(request, response);
            } else {
                deny(request, response, "Accès refusé : réservé aux recruteurs");
            }
            return;
        } else if ("POST".equals(request.getMethod()) && (MATCHING_SCORE.equals(uri) || COVER_LETTER.equals(uri))) {
            boolean letter = COVER_LETTER.equals(uri);
            if (letter && privileged) {
                deny(request, response, "Accès refusé : réservé aux candidats");
                return;
            }
            byte[] body = request.getInputStream().readNBytes(MAX_BODY_BYTES + 1);
            if (body.length > MAX_BODY_BYTES) {
                GatewayErrorWriter.write(response, request, HttpStatus.BAD_REQUEST, "Corps de requête trop volumineux");
                return;
            }
            if (!privileged) {
                String owner = uuidField(body, letter ? "candidateId" : "cvId");
                if (owner == null) {
                    GatewayErrorWriter.write(response, request, HttpStatus.BAD_REQUEST,
                            "Corps de requête invalide : identifiant du candidat manquant");
                    return;
                }
                if (!owner.equalsIgnoreCase(userId)) {
                    deny(request, response, "Accès refusé : ces données appartiennent à un autre candidat");
                    return;
                }
            }
            chain.doFilter(new BufferedBodyRequest(request, body), response);
            return;
        }
        deny(request, response, "Accès refusé : endpoint réservé aux services internes");
    }

    /** Returns this field as a canonical UUID string, or null if the body has no valid one. */
    private String uuidField(byte[] body, String field) {
        try {
            Object value = mapper.readValue(body, Map.class).get(field);
            return value instanceof String s ? UUID.fromString(s).toString() : null;
        } catch (RuntimeException e) {
            return null;
        }
    }

    private static void deny(HttpServletRequest request, HttpServletResponse response, String message)
            throws IOException {
        GatewayErrorWriter.write(response, request, HttpStatus.FORBIDDEN, message);
    }

    /** Re-serves a body already consumed by the filter so the proxy forwards it unchanged. */
    private static final class BufferedBodyRequest extends HttpServletRequestWrapper {

        private final byte[] body;

        BufferedBodyRequest(HttpServletRequest request, byte[] body) {
            super(request);
            this.body = body;
        }

        @Override
        public ServletInputStream getInputStream() {
            ByteArrayInputStream in = new ByteArrayInputStream(body);
            return new ServletInputStream() {
                @Override
                public int read() {
                    return in.read();
                }

                @Override
                public int read(byte[] b, int off, int len) {
                    return in.read(b, off, len);
                }

                @Override
                public boolean isFinished() {
                    return in.available() == 0;
                }

                @Override
                public boolean isReady() {
                    return true;
                }

                @Override
                public void setReadListener(ReadListener listener) {
                    throw new UnsupportedOperationException();
                }
            };
        }

        @Override
        public BufferedReader getReader() {
            String encoding = getCharacterEncoding();
            Charset charset = encoding == null ? StandardCharsets.UTF_8 : Charset.forName(encoding);
            return new BufferedReader(new InputStreamReader(getInputStream(), charset));
        }

        @Override
        public int getContentLength() {
            return body.length;
        }

        @Override
        public long getContentLengthLong() {
            return body.length;
        }
    }
}

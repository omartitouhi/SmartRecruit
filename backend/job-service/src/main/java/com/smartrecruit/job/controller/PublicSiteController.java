package com.smartrecruit.job.controller;

import com.smartrecruit.job.site.OfferFeeds;
import com.smartrecruit.job.site.OfferPage;
import lombok.RequiredArgsConstructor;
import org.springframework.http.CacheControl;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;

import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.UUID;

/** BE-JOB-25: what search engines and job boards read, without an account; nginx gives each its public address. */
@RestController
@RequestMapping("/api/v1/jobs")
@RequiredArgsConstructor
public class PublicSiteController {

    private static final MediaType HTML = new MediaType(MediaType.TEXT_HTML, StandardCharsets.UTF_8);
    private static final MediaType XML = new MediaType(MediaType.APPLICATION_XML, StandardCharsets.UTF_8);
    private static final MediaType TEXT = new MediaType(MediaType.TEXT_PLAIN, StandardCharsets.UTF_8);

    private final OfferPage page;
    private final OfferFeeds feeds;

    /** 200 for an offer that is not online too: the page then says it is not to be indexed. */
    @GetMapping("/{id}/page-head")
    public ResponseEntity<String> head(@PathVariable UUID id) {
        return ResponseEntity.ok().contentType(HTML).body(page.head(id));
    }

    @GetMapping("/{id}/page-content")
    public ResponseEntity<String> content(@PathVariable UUID id) {
        return ResponseEntity.ok().contentType(HTML).body(page.content(id));
    }

    @GetMapping("/feed.xml")
    public ResponseEntity<String> feed(@RequestParam(required = false) UUID companyId) {
        return cached(XML, feeds.jobs(companyId));
    }

    @GetMapping("/sitemap.xml")
    public ResponseEntity<String> sitemap() {
        return cached(XML, feeds.sitemap());
    }

    @GetMapping("/robots.txt")
    public ResponseEntity<String> robots() {
        return cached(TEXT, feeds.robots());
    }

    private static ResponseEntity<String> cached(MediaType type, String body) {
        return ResponseEntity.ok().contentType(type).cacheControl(CacheControl.maxAge(Duration.ofMinutes(10)).cachePublic()).body(body);
    }
}

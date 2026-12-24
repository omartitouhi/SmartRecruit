package com.smartrecruit.job.search;

import com.smartrecruit.job.model.Job;
import jakarta.persistence.PostPersist;
import jakarta.persistence.PostRemove;
import jakarta.persistence.PostUpdate;
import lombok.RequiredArgsConstructor;
import org.springframework.context.ApplicationEventPublisher;
import org.springframework.stereotype.Component;

/** BE-OPS-15: announces every write of an offer, so that no service has to think of the search index. */
@Component
@RequiredArgsConstructor
public class JobChangeListener {

    private final ApplicationEventPublisher events;

    @PostPersist
    @PostUpdate
    @PostRemove
    void changed(Job job) {
        events.publishEvent(new JobChanged(job.getId()));
    }
}

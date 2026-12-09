
'use client';

import React from 'react';
import FullCalendar from '@fullcalendar/react';
import dayGridPlugin from '@fullcalendar/daygrid';
import interactionPlugin from '@fullcalendar/interaction';
import { useRouter } from 'next/navigation';

const Calendar = ({ calendarTitle, initialEvents = [] }) => {
  const router = useRouter();

  const handleEventClick = (info) => {
    const type = info.event.extendedProps.type;
    if (type === 'workout') {
      window.location.href = `/workouts?date=${info.event.startStr}`;
      return;
    } else if (type === 'manualWorkout') {
      window.location.href = `/workout-log?date=${info.event.startStr}`;
      return;
    } else {
      window.location.href = `/meals?date=${info.event.startStr}`;
    }
  };

  const renderEventContent = (eventInfo) => {
    const type = eventInfo.event.extendedProps.type;
    const label = type === 'workout' ? 'Workout' : type === 'manualWorkout' ? 'Workout log' : 'Meals';
    return (
      <span
        className="calendar-pill"
        onClick={(e) => {
          e.preventDefault();
          handleEventClick(eventInfo);
        }}
        style={{ cursor: 'pointer' }}
      >
        {label}
      </span>
    );
  };

  return (
    <div>
      <h2 className="page-title" style={{ fontSize: 20, fontWeight: 800, marginBottom: 12 }}>{calendarTitle}</h2>
      <p className="muted" style={{ marginBottom: 12 }}>Select a day to view or log a workout.</p>
      <FullCalendar
        plugins={[dayGridPlugin, interactionPlugin]}
        initialView="dayGridMonth"
        events={initialEvents}
        eventContent={renderEventContent}
        dateClick={(info) => router.push(`/workout-log?date=${info.dateStr}`)}
        height="auto"
      />
    </div>
  );
};

export default Calendar;

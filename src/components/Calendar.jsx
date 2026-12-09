
'use client';

import React from 'react';
import FullCalendar from '@fullcalendar/react';
import dayGridPlugin from '@fullcalendar/daygrid';
import interactionPlugin from '@fullcalendar/interaction';

const Calendar = ({ calendarTitle, initialEvents = [] }) => {

  const handleEventClick = (info) => {
    const type = info.event.extendedProps.type;
    if (type === 'workout') {
      window.location.href = `/workouts?date=${info.event.startStr}`;
      return;
    } else {
      window.location.href = `/meals?date=${info.event.startStr}`;
    }
  };

  const renderEventContent = (eventInfo) => {
    const type = eventInfo.event.extendedProps.type;
    const label = type === 'workout' ? 'Workout' : 'Meals';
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
      <FullCalendar
        plugins={[dayGridPlugin, interactionPlugin]}
        initialView="dayGridMonth"
        events={initialEvents}
        eventContent={renderEventContent}
        height="auto"
      />
    </div>
  );
};

export default Calendar;

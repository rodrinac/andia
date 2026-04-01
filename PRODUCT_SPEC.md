# Andia Product Spec

## Overview

Andia is a mobile-first travel app for an Italy trip in April, focused on Rome and Naples. It transforms a Notion-based itinerary into an interactive map experience where the user can see upcoming stops, track what is next, attach memories to places, and generate a post-trip album.

The product should feel like a travel companion during the trip and a memory-curation tool after the trip.

## Problem

The current itinerary exists in Notion as a table database. While it is useful for planning, it is not ideal for navigating a trip in real time or capturing memories in a place-based way.

The app needs to:

- make the itinerary easier to understand spatially
- show where the user is going next
- connect each place with visual memories
- make post-trip album creation easier

## Vision

The user opens the app and immediately sees a map of their trip with pins for attractions, hostels, transit points, and saved tips. Each place can be opened to view planning details and attach up to 4 photos or videos. As the trip progresses, the app becomes a visual logbook that can later generate a customized album and export-ready content.

## Target User

- A solo traveler or couple traveling through Italy
- Comfortable using Notion for planning
- Wants a lightweight, visually organized trip companion
- Cares about both planning and memory capture

## Primary Use Cases

1. Before the trip, import or recreate itinerary items from Notion.
2. During the trip, open a map and understand where to go next.
3. Tap a place pin to see notes, booking info, tickets, and local tips.
4. Attach up to 4 photos or videos to each place while traveling.
5. After the trip, browse memories by place and generate a curated album.
6. Export content to destinations such as Google Photos workflows or collage-friendly social formats.

## Core Experience Principles

- Map first: geography should be the main navigation layer
- Trip timeline clarity: the next stop should always be obvious
- Place-based memory capture: media belongs to locations, not just dates
- Fast mobile interaction: important actions should take 1 to 2 taps
- Warm visual design: the experience should feel personal, calm, and travel-oriented

## Core Features

### 1. Interactive Map

- Show all itinerary items as pins on a map
- Use visually distinct markers for categories such as attraction, hostel, food, transit, and note
- Support map interactions such as tap pin, zoom, pan, and recenter
- Highlight the current day or current route when relevant

### 2. Trip Timeline

- Show the ordered itinerary for the current day and upcoming days
- Make the next destination clear from both the map and list views
- Allow switching between map view and itinerary view

### 3. Place Detail

Each pinned place should support:

- title
- location
- category
- scheduled day/time
- notes
- ticket or reservation details
- hostel/accommodation details when relevant
- travel tips
- up to 4 attached photos or videos

### 4. Media Capture

- Add photos or videos directly from the device
- Limit attachments to 4 media items per place
- Show media in a compact gallery inside the place detail view
- Preserve the connection between media and the place where it was captured

### 5. Post-Trip Album Builder

- Generate an album view grouped by place and trip order
- Surface the best media per stop
- Support a customizable sequence for storytelling
- Prepare exports suitable for sharing or moving into other platforms

### 6. Export and Sharing

Initial export targets:

- export-ready album structure for Google Photos workflows
- Instagram collage-friendly layouts or grouped media selections

For MVP, this can begin as structured export packages or layout-ready groupings rather than deep direct integrations.

## Information Architecture

Main navigation should likely include:

- Map
- Itinerary
- Album
- Settings

## Data Model

### Trip

- id
- title
- start date
- end date
- destinations

### Place Pin

- id
- trip id
- title
- city
- latitude
- longitude
- category
- date
- start time
- end time
- sequence order
- status
- notes
- tips
- reservation info
- external link

### Media Item

- id
- place pin id
- type: photo or video
- local uri or storage reference
- created at
- caption
- sort order

## Categories

Suggested default categories:

- attraction
- hostel
- food
- transit
- photo spot
- tip

## Main Screens

### 1. Map Home

- full-screen map
- floating card for next destination
- quick filters by category or day
- tap a pin to open place details

### 2. Itinerary View

- day-grouped list of places
- simple route/order visualization
- quick access to ticket info and notes

### 3. Place Details

- place summary
- date/time and category
- notes and reservation details
- media gallery with max 4 items
- add photo/video action

### 4. Album View

- story-like grouped memories by place or day
- reorder or curate highlights
- export actions

## MVP Scope

The first build should focus on:

- manually creating and editing itinerary places
- interactive map with pins
- itinerary list grouped by day
- place detail pages
- support for attaching up to 4 photos/videos per place
- basic album view generated from saved places and media

## Post-MVP Ideas

- Notion sync or import
- route generation between stops
- offline mode
- collaborative trip sharing
- automatic best-photo suggestions
- richer exports
- city guides and contextual recommendations

## UX Direction

The visual language should be inspired by Catppuccin Latte:

- warm cream backgrounds
- soft blue, green, peach, and mauve accents used intentionally
- gentle contrast, readable typography, and low visual harshness
- polished card surfaces and soft borders
- expressive but clean travel-focused visuals

Avoid a generic productivity-app look. The product should feel more like a personal travel journal with map intelligence than a plain database viewer.

## Technical Direction

The codebase should favor:

- mobile-first architecture
- clear separation between trip data, place data, and media data
- a map provider abstraction if possible
- a storage approach that can support local media attachments cleanly
- future export pipelines without major data restructuring

## Open Product Questions

- Will the first version support only one trip or multiple trips?
    Dev nove: each trip should be it' own diary/album/page.
- Should Notion import be part of MVP or deferred?
    Dev note: leave Notion out of the MVP, it is just a reference for now.
- Should the app work fully offline during travel?
    Dev note: yes. online sync can stay be optional for now.
- Do exports need to be direct integrations or just well-structured output packages first?
    Dev note: just well-structured output packages first for now.
- Should media capture happen only inside place pages, or also from a global camera/import flow?
    Dev note: media capture should be only inside the app for now.

package engine

import (
	"context"
	"sort"

	"algeriaguessr/internal/protocol"
)

func (a *actor) buildDashboard(ctx context.Context) *LiveDashboard {
	teams := make([]teamRow, 0, len(a.teamOrder))
	rows, err := a.pool.Query(ctx, `SELECT id, name, status FROM teams ORDER BY id ASC`)
	if err == nil {
		for rows.Next() {
			var t teamRow
			if scanErr := rows.Scan(&t.ID, &t.Name, &t.Status); scanErr == nil {
				teams = append(teams, t)
			}
		}
		rows.Close()
	}
	if len(teams) == 0 {
		for _, id := range a.teamOrder {
			teams = append(teams, a.teams[id])
		}
	}

	brief := a.sessionBrief()
	dash := &LiveDashboard{
		Session: brief,
		Round:   a.round,
		State:   string(a.state),
	}
	if a.state == protocol.SessionRoundActive {
		ms := a.deadline.UnixMilli()
		dash.DeadlineAt = &ms
	}
	if a.state == protocol.SessionPaused {
		ms := a.pausedRemaining.Milliseconds()
		dash.PausedRemainingMs = &ms
	}
	active := 0
	for _, t := range teams {
		if t.Status == "DISQUALIFIED" {
			continue
		}
		active++
	}
	dash.Counts = LiveCounts{Submitted: a.submittedCount(), Active: active}
	truth := a.images[a.round]
	for _, t := range teams {
		seat := a.seat(t.ID)
		lt := LiveTeam{
			TeamID:    t.ID,
			Team:      t.Name,
			Status:    t.Status,
			Connected: len(a.aud.TeamTabs(t.ID)) > 0,
			Seat:      string(seat.Status),
		}
		if seat.Status == protocol.SeatOccupied {
			lt.Seat = "occupied"
		}
		if d, ok := a.drafts[t.ID]; ok && (d.Lat != nil || d.Lng != nil || d.Year != nil) {
			lt.HasDraft = true
			lt.Lat, lt.Lng, lt.Year = d.Lat, d.Lng, d.Year
		}
		if res := a.results[t.ID]; res != nil && res.Submitted {
			lt.Submitted = true
			lt.AutoSubmitted = res.Auto
			lat, lng, year := res.Lat, res.Lng, res.Year
			lt.Lat, lt.Lng, lt.Year = &lat, &lng, &year
			if truth.ID != "" {
				d := res.DistanceKm
				dy := res.YearDelta
				lt.DistanceKm = &d
				lt.YearDelta = &dy
			}
		}
		dash.Teams = append(dash.Teams, lt)
	}
	return dash
}

func (a *actor) sessionBrief() SessionBrief {
	brief := SessionBrief{
		ID: a.id, Title: a.title, State: a.state, CTFBudget: a.budget,
		CurrentRound: a.round,
	}
	rounds := make([]roundConfig, 0, len(a.rounds))
	for _, rc := range a.rounds {
		rounds = append(rounds, rc)
	}
	sort.Slice(rounds, func(i, j int) bool { return rounds[i].Round < rounds[j].Round })
	for _, rc := range rounds {
		img := a.images[rc.Round]
		sr := SessionRoundBrief{
			Round: rc.Round, ImageID: rc.ImageID, DurationS: rc.DurationS,
			Multiplier: rc.Multiplier, Voided: rc.Voided, VoidReason: rc.VoidReason,
		}
		if img.ID != "" {
			sr.Image = &ImageBrief{
				ID: img.ID, Author: img.Author, PlaceName: img.PlaceName, Wilaya: img.Wilaya,
				Region: img.Region, Difficulty: img.Difficulty, TrueYear: img.Year,
			}
		}
		brief.Rounds = append(brief.Rounds, sr)
	}
	return brief
}

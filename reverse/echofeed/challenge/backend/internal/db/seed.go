package db

import (
	"context"
	"crypto/rand"
	"encoding/base64"
	"fmt"
	"time"

	"echofeed/internal/legacycrypto"

	"github.com/google/uuid"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
	"golang.org/x/crypto/bcrypt"
)

type seededUser struct {
	ID       uuid.UUID
	Username string
	Bio      string
}

func seedTeam(ctx context.Context, pool *pgxpool.Pool, teamID string, rootSecret []byte, flag string) error {
	var exists bool
	if err := pool.QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM team_flag WHERE id = 1)`).Scan(&exists); err != nil {
		return err
	}
	if exists {
		return nil
	}

	tx, err := pool.Begin(ctx)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx) //nolint:errcheck

	now := time.Now().UTC()
	alice := seededUser{
		ID:       uuid.New(),
		Username: "alice_dev",
		Bio:      "Backend developer. Still migrating my old EchoFeed archive one post at a time.",
	}
	marcus := seededUser{
		ID:       uuid.New(),
		Username: "marcus_sec",
		Bio:      "Security engineer. I break things so you do not have to.",
	}

	aliceSeed := randomBytes(32)
	alicePassword := randomPassword()
	aliceHash, err := bcrypt.GenerateFromPassword([]byte(alicePassword), 10)
	if err != nil {
		return err
	}
	if err := insertUser(ctx, tx, alice, string(aliceHash), now.Add(-400*24*time.Hour), true); err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `INSERT INTO account_recovery_secrets (account_id, recovery_seed, created_at) VALUES ($1, $2, $3)`,
		alice.ID, aliceSeed, now); err != nil {
		return err
	}
	envelope, err := legacycrypto.SealEnvelope(rootSecret, alice.ID, aliceSeed, now.Unix())
	if err != nil {
		return err
	}
	if _, err := tx.Exec(ctx, `INSERT INTO legacy_migration_records
		(record_id, account_uuid, display_name, envelope_b64, created_at, format_version)
		VALUES ($1, $2, $3, $4, $5, 1)`,
		uuid.New(), alice.ID, alice.Username, envelope, now.Add(-30*24*time.Hour)); err != nil {
		return err
	}

	marcusHash, err := bcrypt.GenerateFromPassword([]byte(randomPassword()), 10)
	if err != nil {
		return err
	}
	if err := insertUser(ctx, tx, marcus, string(marcusHash), now.Add(-390*24*time.Hour), true); err != nil {
		return err
	}

	fillerNames := []string{
		"dev_nora", "ops_yacine", "sara_codes", "amine_ml", "lina_ui",
		"karim_net", "maya_data", "youcef_cloud", "ines_qa", "walid_ops",
	}
	fillerBios := []string{
		"Shipping small things consistently.",
		"Infrastructure, coffee, repeat.",
		"Frontend and design systems.",
		"Machine learning and too many notebooks.",
		"Making interfaces a little calmer.",
		"Networks, packets and pcap files.",
		"Data pipelines and dashboards.",
		"Cloud infrastructure and automation.",
		"Quality is a feature.",
		"On-call survivor.",
	}
	fillers := make([]seededUser, 0, len(fillerNames))
	for index, name := range fillerNames {
		hash, err := bcrypt.GenerateFromPassword([]byte(randomPassword()), 10)
		if err != nil {
			return err
		}
		user := seededUser{
			ID:       uuid.New(),
			Username: name,
			Bio:      fillerBios[index],
		}
		if err := insertUser(ctx, tx, user, string(hash), now.Add(time.Duration(-(300-index*11))*24*time.Hour), true); err != nil {
			return err
		}
		fillers = append(fillers, user)
	}

	postBodies := []string{
		"Small release today. Nothing dramatic, and that is the point.",
		"Reading old migration notes and remembering why we retired that importer.",
		"The best debugging tool is still a second pair of eyes.",
		"Finally cleaned up my bookmarks. It only took three years.",
		"Reminder: rotate your tokens, then rotate them again.",
		"The legacy archive format was a mistake, but it is our mistake.",
		"Shipping a tiny UI fix and calling it a day.",
		"Postgres is doing Postgres things again.",
		"Security review tomorrow. Bring your worst assumptions.",
		"Documentation is a love letter to your future self.",
	}
	allUsers := append([]seededUser{alice, marcus}, fillers...)
	for userIndex, user := range allUsers {
		for postIndex := 0; postIndex < 3; postIndex++ {
			body := postBodies[(userIndex*3+postIndex)%len(postBodies)]
			created := now.Add(time.Duration(-(userIndex*7 + postIndex*3 + 1)) * time.Hour)
			if _, err := tx.Exec(ctx, `INSERT INTO posts (id, author_id, body, created_at) VALUES ($1, $2, $3, $4)`,
				uuid.New(), user.ID, body, created); err != nil {
				return err
			}
		}
	}

	// Alice and Marcus follow each other; most filler users follow Alice.
	for _, pair := range [][2]uuid.UUID{{alice.ID, marcus.ID}, {marcus.ID, alice.ID}} {
		if _, err := tx.Exec(ctx, `INSERT INTO follows (follower_id, followed_id, created_at) VALUES ($1, $2, $3)`,
			pair[0], pair[1], now.Add(-100*24*time.Hour)); err != nil {
			return err
		}
	}
	for _, filler := range fillers {
		if _, err := tx.Exec(ctx, `INSERT INTO follows (follower_id, followed_id, created_at) VALUES ($1, $2, $3)`,
			filler.ID, alice.ID, now.Add(-90*24*time.Hour)); err != nil {
			return err
		}
	}

	flagConversation := uuid.New()
	if _, err := tx.Exec(ctx, `INSERT INTO conversations (id, created_at) VALUES ($1, $2)`,
		flagConversation, now.Add(-20*24*time.Hour)); err != nil {
		return err
	}
	for _, participant := range []uuid.UUID{alice.ID, marcus.ID} {
		if _, err := tx.Exec(ctx, `INSERT INTO conversation_participants (conversation_id, user_id) VALUES ($1, $2)`,
			flagConversation, participant); err != nil {
			return err
		}
	}
	messages := []struct {
		sender uuid.UUID
		body   string
		at     time.Time
	}{
		{marcus.ID, "Did the old archive import ever finish?", now.Add(-19 * 24 * time.Hour)},
		{alice.ID, "Almost. The legacy directory still lists my old account.", now.Add(-18*24*time.Hour - 3*time.Hour)},
		{marcus.ID, "Keep the final flag message here so we do not lose it.", now.Add(-18 * 24 * time.Hour)},
		{alice.ID, flag, now.Add(-18*24*time.Hour + time.Minute)},
	}
	for _, message := range messages {
		if _, err := tx.Exec(ctx, `INSERT INTO messages (id, conversation_id, sender_id, body, created_at) VALUES ($1, $2, $3, $4, $5)`,
			uuid.New(), flagConversation, message.sender, message.body, message.at); err != nil {
			return err
		}
	}

	// A harmless conversation so the messages screen is not empty for the NPCs.
	fillerConversation := uuid.New()
	if _, err := tx.Exec(ctx, `INSERT INTO conversations (id, created_at) VALUES ($1, $2)`,
		fillerConversation, now.Add(-40*24*time.Hour)); err != nil {
		return err
	}
	for _, participant := range []uuid.UUID{alice.ID, fillers[0].ID} {
		if _, err := tx.Exec(ctx, `INSERT INTO conversation_participants (conversation_id, user_id) VALUES ($1, $2)`,
			fillerConversation, participant); err != nil {
			return err
		}
	}
	if _, err := tx.Exec(ctx, `INSERT INTO messages (id, conversation_id, sender_id, body, created_at) VALUES ($1, $2, $3, $4, $5)`,
		uuid.New(), fillerConversation, fillers[0].ID, "The new feed is much faster.", now.Add(-39*24*time.Hour)); err != nil {
		return err
	}

	// Decoy migration rows. They are not valid envelopes for any target account.
	for index := 0; index < 3; index++ {
		user := fillers[index]
		decoy := make([]byte, 89)
		if _, err := rand.Read(decoy); err != nil {
			return err
		}
		copy(decoy[:4], []byte("EMB1"))
		if _, err := tx.Exec(ctx, `INSERT INTO legacy_migration_records
			(record_id, account_uuid, display_name, envelope_b64, created_at, format_version)
			VALUES ($1, $2, $3, $4, $5, 1)`,
			uuid.New(), user.ID, user.Username, base64.RawURLEncoding.EncodeToString(decoy), now.Add(-60*24*time.Hour)); err != nil {
			return err
		}
	}

	if _, err := tx.Exec(ctx, `INSERT INTO team_flag (id, flag) VALUES (1, $1)`, flag); err != nil {
		return err
	}
	if err := tx.Commit(ctx); err != nil {
		return err
	}
	_ = teamID
	return nil
}

func insertUser(ctx context.Context, tx pgx.Tx, user seededUser, passwordHash string, createdAt time.Time, isNPC bool) error {
	email := user.Username + "@echofeed.local"
	_, err := tx.Exec(ctx, `INSERT INTO users
		(id, username, email, password_hash, bio, avatar_url, created_at, is_npc)
		VALUES ($1, $2, $3, $4, $5, NULL, $6, $7)`,
		user.ID, user.Username, email, passwordHash, user.Bio, createdAt, isNPC)
	if err != nil {
		return fmt.Errorf("insert user %s: %w", user.Username, err)
	}
	return nil
}

func randomBytes(length int) []byte {
	buffer := make([]byte, length)
	if _, err := rand.Read(buffer); err != nil {
		panic(err)
	}
	return buffer
}

func randomPassword() string {
	return base64.RawURLEncoding.EncodeToString(randomBytes(24))
}

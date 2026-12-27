CREATE TABLE "gsc_ai_daily_page" (
	"project_id" text NOT NULL,
	"date" text NOT NULL,
	"page" text NOT NULL,
	"clicks" integer NOT NULL,
	"impressions" integer NOT NULL,
	CONSTRAINT "gsc_ai_daily_page_project_id_date_page_pk" PRIMARY KEY("project_id","date","page")
);
--> statement-breakpoint
CREATE TABLE "gsc_ai_daily_site" (
	"project_id" text NOT NULL,
	"date" text NOT NULL,
	"clicks" integer NOT NULL,
	"impressions" integer NOT NULL,
	CONSTRAINT "gsc_ai_daily_site_project_id_date_pk" PRIMARY KEY("project_id","date")
);
--> statement-breakpoint
ALTER TABLE "gsc_ai_daily_page" ADD CONSTRAINT "gsc_ai_daily_page_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "gsc_ai_daily_site" ADD CONSTRAINT "gsc_ai_daily_site_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "gsc_ai_daily_page_page_idx" ON "gsc_ai_daily_page" USING btree ("project_id","page","date");
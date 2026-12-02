import {
  IsArray,
  IsBoolean,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  IsUUID,
  IsUrl,
  Max,
  MaxLength,
  Min,
  ValidateIf,
} from 'class-validator';

const CATEGORIES = [
  'meetup', 'workshop', 'code_camp', 'hackathon', 'summit',
  'volunteer_training', 'hq_training', 'meeting', 'other',
  // Legacy — kept valid so older events and older app versions still save.
  'tech_talk', 'brown_bag', 'social', 'networking',
] as const;

const DEVCON_CATEGORIES = ['devcon', 'she', 'kids', 'campus'] as const;

const VISIBILITIES = ['public', 'unlisted', 'draft'] as const;

export class CreateEventDto {
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  title!: string;

  @IsOptional()
  @IsString()
  @MaxLength(5000)
  description?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  location?: string | null;

  @IsOptional()
  @IsString()
  event_date?: string | null;

  @IsOptional()
  @IsString()
  end_date?: string | null;

  @IsOptional()
  @IsIn(CATEGORIES)
  category?: string | null;

  @IsOptional()
  @IsIn(DEVCON_CATEGORIES)
  devcon_category?: string | null;

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  tags?: string[] | null;

  @IsOptional()
  @IsIn(VISIBILITIES)
  visibility?: string | null;

  @IsOptional()
  @IsBoolean()
  is_free?: boolean | null;

  @IsOptional()
  ticket_price_php?: number | null;

  @IsOptional()
  capacity?: number | null;

  @IsOptional()
  @IsInt()
  @Min(0)
  @Max(10000)
  no_show_buffer?: number;

  @IsOptional()
  @IsBoolean()
  registration_closed?: boolean;

  @IsOptional()
  points_value?: number | null;

  @IsOptional()
  volunteer_points?: number | null;

  @IsOptional()
  @IsBoolean()
  requires_approval?: boolean | null;

  @IsOptional()
  @IsBoolean()
  is_chapter_locked?: boolean | null;

  @IsOptional()
  @IsBoolean()
  is_external?: boolean | null;

  @IsOptional()
  @IsString()
  @MaxLength(512)
  external_registration_url?: string | null;

  @IsOptional()
  @ValidateIf((o: CreateEventDto) => o.cover_image_url != null && o.cover_image_url !== '')
  @IsUrl({ require_protocol: true, protocols: ['https', 'http'] })
  @MaxLength(512)
  cover_image_url?: string | null;

  @IsOptional()
  @ValidateIf((o: CreateEventDto) => o.poster_image_url != null && o.poster_image_url !== '')
  @IsUrl({ require_protocol: true, protocols: ['https', 'http'] })
  @MaxLength(512)
  poster_image_url?: string | null;

  @IsOptional()
  @IsString()
  @MaxLength(300)
  slug?: string | null;

  @IsOptional()
  custom_form_schema?: unknown;

  /** hq_admin+ only: override the chapter this event belongs to. */
  @IsOptional()
  @IsUUID()
  chapter_id?: string | null;
}

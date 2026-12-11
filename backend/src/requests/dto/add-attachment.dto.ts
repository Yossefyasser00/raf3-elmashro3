import { IsInt, IsOptional, IsString, MaxLength, Min } from 'class-validator';

export class AddAttachmentDto {
  @IsString()
  @MaxLength(255)
  fileName: string;

  @IsString()
  fileUrl: string;

  @IsOptional()
  @IsString()
  fileType?: string;

  @IsOptional()
  @IsInt()
  @Min(1)
  fileSize?: number;
}

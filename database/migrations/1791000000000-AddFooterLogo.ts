import { MigrationInterface, QueryRunner } from "typeorm";

export class AddFooterLogo1791000000000 implements MigrationInterface {
  name = "AddFooterLogo1791000000000";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "site_footer" ADD COLUMN "url_logo" character varying(200)`);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`ALTER TABLE "site_footer" DROP COLUMN "url_logo"`);
  }
}

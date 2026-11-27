import { Not } from "typeorm";
import { getDataSource } from "@/lib/data-source";
import { authorizeWrite } from "@/lib/auth";
import { Kategori } from "@/entities";
import { ok, fail, readJson, intId, isPgUnique, isPgFk, serverError } from "@/lib/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ id: string }> };

export async function PUT(req: Request, ctx: Ctx) {
  try {
    const auth = await authorizeWrite(req);
    if ("denied" in auth) return auth.denied;

    const id = intId((await ctx.params).id);
    if (id === null) return fail("id kategori harus integer valid", 400);

    const body = await readJson(req);
    const nama = typeof body?.namaKategori === "string" ? body.namaKategori.trim() : "";
    if (!nama) return fail("namaKategori wajib diisi", 400);
    if (nama.length > 50) return fail("namaKategori maksimal 50 karakter", 400);

    const ds = await getDataSource();
    const repo = ds.getRepository<Kategori>(Kategori);
    const existing = await repo.findOneBy({ id });
    if (!existing) return fail("Kategori tidak ditemukan", 404);

    if (await repo.existsBy({ namaKategori: nama, id: Not(id) })) {
      return fail("Kategori sudah ada", 409);
    }

    try {
      existing.namaKategori = nama;
      const saved = await repo.save(existing);
      return ok({ id: saved.id, namaKategori: saved.namaKategori }, "Kategori diperbarui");
    } catch (err) {
      if (isPgUnique(err)) return fail("Kategori sudah ada", 409);
      throw err;
    }
  } catch (err) {
    console.error("PUT /api/kategori/[id]", err);
    return serverError();
  }
}

export async function DELETE(req: Request, ctx: Ctx) {
  try {
    const auth = await authorizeWrite(req);
    if ("denied" in auth) return auth.denied;

    const id = intId((await ctx.params).id);
    if (id === null) return fail("id kategori harus integer valid", 400);

    const ds = await getDataSource();
    const repo = ds.getRepository<Kategori>(Kategori);

    try {
      const res = await repo.delete({ id });
      if (!res.affected) return fail("Kategori tidak ditemukan", 404);
      return ok(null, "Kategori dihapus");
    } catch (err) {
      if (isPgFk(err)) {
        return fail("Kategori masih memiliki sub-kategori terkait dan tidak dapat dihapus", 409);
      }
      throw err;
    }
  } catch (err) {
    console.error("DELETE /api/kategori/[id]", err);
    return serverError();
  }
}

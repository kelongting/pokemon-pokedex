package com.pokedex.liquidglass

import org.junit.Assert.assertArrayEquals
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertNull
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.rules.TemporaryFolder
import java.io.File
import java.net.URI
import java.nio.channels.FileChannel
import java.nio.file.StandardOpenOption
import java.util.concurrent.Callable
import java.util.concurrent.CountDownLatch
import java.util.concurrent.Executors
import java.util.concurrent.atomic.AtomicInteger

class MediaRoutingAndHandlerTest {

    @get:Rule
    val tempFolder = TemporaryFolder()

    @Test
    fun routeParserCoversWhitelistInvalidPathsAndManagementShortCircuit() {
        // 合法宝可梦图片/音频路由（去前导零、slug 清洗、忽略 pv）
        val r1 = MediaRouteParser.parse("/api/media/image/0025/artwork", null)
        assertTrue(r1 is MediaRouteResult.PokemonMedia)
        r1 as MediaRouteResult.PokemonMedia
        assertEquals(25, r1.numericId)
        assertEquals("image/artwork/25", r1.cacheKey)

        val r2 = MediaRouteParser.parse("/api/media/audio/0025/cry-latest", "pikachu")
        assertTrue(r2 is MediaRouteResult.PokemonMedia)
        r2 as MediaRouteResult.PokemonMedia
        assertEquals("audio/cry-latest/25", r2.cacheKey)
        assertEquals("pikachu", r2.slug)

        // cry-legacy > 649 直接 404
        assertTrue(MediaRouteParser.parse("/api/media/audio/650/cry-legacy") is MediaRouteResult.NotFound)
        assertTrue(MediaRouteParser.parse("/api/media/audio/649/cry-legacy") is MediaRouteResult.PokemonMedia)

        // 越界 ID 或非法变体 -> 400
        assertTrue(MediaRouteParser.parse("/api/media/image/0/artwork") is MediaRouteResult.BadRequest)
        assertTrue(MediaRouteParser.parse("/api/media/image/100001/artwork") is MediaRouteResult.BadRequest)
        assertTrue(MediaRouteParser.parse("/api/media/image/25/unknown-variant") is MediaRouteResult.BadRequest)

        // 资产路由（trainer/badge/item/location-map/location-scene）
        val assetOk = MediaRouteParser.parse("/api/media/trainer/cynthia")
        assertTrue(assetOk is MediaRouteResult.AssetMedia)
        assertEquals("image/trainer/cynthia", (assetOk as MediaRouteResult.AssetMedia).cacheKey)
        val mapOk = MediaRouteParser.parse("/api/media/location-map/kanto-gen1-map")
        assertTrue(mapOk is MediaRouteResult.AssetMedia)
        assertEquals("image/location-map/kanto-gen1-map", (mapOk as MediaRouteResult.AssetMedia).cacheKey)
        val sceneOk = MediaRouteParser.parse("/api/media/location-scene/vermilion-city-scene")
        assertTrue(sceneOk is MediaRouteResult.AssetMedia)
        assertEquals("image/location-scene/vermilion-city-scene", (sceneOk as MediaRouteResult.AssetMedia).cacheKey)
        assertTrue(MediaRouteParser.parse("/api/media/trainer") is MediaRouteResult.BadRequest)
        assertTrue(MediaRouteParser.parse("/api/media/trainer/BadUpper") is MediaRouteResult.BadRequest)
        assertTrue(MediaRouteParser.parse("/api/media/item/a/b") is MediaRouteResult.BadRequest)
        assertTrue(MediaRouteParser.parse("/api/media/location-map") is MediaRouteResult.BadRequest)
        assertTrue(MediaRouteParser.parse("/api/media/location-map/BadUpper") is MediaRouteResult.BadRequest)
        assertTrue(MediaRouteParser.parse("/api/media/location-scene/a/b") is MediaRouteResult.BadRequest)

        // 管理接口短路 -> ShortCircuit404（防 Capacitor html5mode 误返 200 index.html）
        assertTrue(MediaRouteParser.parse("/api/cache/stats") is MediaRouteResult.ShortCircuit404)
        assertTrue(MediaRouteParser.parse("/api/cache") is MediaRouteResult.ShortCircuit404)
        assertTrue(MediaRouteParser.parse("/api/media-pack/stats") is MediaRouteResult.ShortCircuit404)
        assertTrue(MediaRouteParser.parse("/api/media-pack/import") is MediaRouteResult.ShortCircuit404)

        // 静态资源和 SPA 路由透传
        assertTrue(MediaRouteParser.parse("/data/pokemon-index.json") is MediaRouteResult.Passthrough)
        assertTrue(MediaRouteParser.parse("/assets/app.js") is MediaRouteResult.Passthrough)
        assertTrue(MediaRouteParser.parse("/pokemon/0025") is MediaRouteResult.Passthrough)
    }

    @Test
    fun upstreamPolicyEnforcesHttpsWhitelistAnd52PokeRefererOnly() {
        // 4 个批准域名 HTTPS 放行
        assertNotNull(UpstreamPolicy.parseApprovedUrl("https://cdn.jsdelivr.net/gh/PokeAPI/sprites@master/sprites/pokemon/25.png"))
        assertNotNull(UpstreamPolicy.parseApprovedUrl("https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/25.png"))
        assertNotNull(UpstreamPolicy.parseApprovedUrl("https://play.pokemonshowdown.com/audio/cries/pikachu.mp3"))
        assertNotNull(UpstreamPolicy.parseApprovedUrl("https://media.52poke.com/wiki/a/a5/test.png"))

        // 拦截 HTTP、非白名单域名、userinfo 注入
        assertNull(UpstreamPolicy.parseApprovedUrl("http://media.52poke.com/wiki/a/a5/test.png"))
        assertNull(UpstreamPolicy.parseApprovedUrl("https://evil.example.com/25.png"))
        assertNull(UpstreamPolicy.parseApprovedUrl("https://user:pass@media.52poke.com/wiki/a/a5/test.png"))

        // 仅对 media.52poke.com / *.52poke.com 注入 Referer
        val headers52 = UpstreamPolicy.buildRequestHeaders(URI("https://media.52poke.com/wiki/x.png"), "image")
        assertEquals("https://wiki.52poke.com/", headers52["Referer"])

        val headersJsDelivr = UpstreamPolicy.buildRequestHeaders(URI("https://cdn.jsdelivr.net/gh/x.png"), "image")
        assertNull(headersJsDelivr["Referer"])
        assertTrue(headersJsDelivr["User-Agent"]?.contains("PokedexAndroid") == true)

        val headersShowdown = UpstreamPolicy.buildRequestHeaders(URI("https://play.pokemonshowdown.com/audio/cries/pikachu.mp3"), "audio")
        assertNull(headersShowdown["Referer"])
    }

    @Test
    fun threeTierLookupInFlightDedupAndRange206And416Responses() {
        val store = MediaPackStore(tempFolder.newFolder("tier-pack"), delayedCleanupMs = 0L)
        val cache = OnlineMediaCache(tempFolder.newFolder("tier-cache"), maxBytes = 10_000_000L, flushDelayMs = 0L)

        // 加载真实的 APK assets 清单（未同步时回退主仓 public/data）验证资产查表
        val assetsDataDir = listOf(
            File("src/main/assets/public/data"),
            File("../../public/data"),
            File("../public/data"),
            File("public/data"),
        ).firstOrNull { File(it, "battle-media-manifest.json").isFile }
            ?: error("找不到媒体清单目录，当前工作目录: ${File(".").absolutePath}")
        val manifestRepo = AssetManifestRepository.fromFiles(
            File(assetsDataDir, "battle-media-manifest.json"),
            File(assetsDataDir, "item-media-manifest.json"),
        )
        assertNotNull(manifestRepo.resolve("trainer", "cynthia"))
        assertNotNull(manifestRepo.resolve("item", "ability-capsule"))

        val fakeMp3Cry = ByteArray(256) { i -> (i and 0xFF).toByte() }.apply {
            this[0] = 0xFF.toByte()
            this[1] = 0xFB.toByte()
            this[2] = 0x94.toByte()
            this[3] = 0xC4.toByte()
        }

        val fetchCounter = AtomicInteger(0)
        val fetchGate = CountDownLatch(1)
        val handler = MediaRequestHandler(
            mediaPackStore = store,
            onlineMediaCache = cache,
            assetManifestRepository = manifestRepo,
            upstreamClient = UpstreamHttpClient { uri, _, _, _ ->
                fetchCounter.incrementAndGet()
                fetchGate.await()
                assertTrue(uri.host == "cdn.jsdelivr.net" || uri.host == "raw.githubusercontent.com")
                UpstreamFetchResponse(
                    statusCode = 200,
                    contentType = "audio/ogg", // 上游标 ogg，但真实魔数为 MP3 FF FB
                    body = fakeMp3Cry,
                )
            },
        )

        // 1. 并发 6 个线程请求同一未命中资源，验证 inFlight 去重只回源 1 次且返回真实 audio/mpeg
        val pool = Executors.newFixedThreadPool(6)
        try {
            val tasks = (0 until 6).map {
                Callable {
                    handler.handle("GET", "/api/media/audio/25/cry-latest", "pikachu")
                }
            }
            val futures = tasks.map { pool.submit(it) }
            Thread.sleep(60)
            fetchGate.countDown()

            for (f in futures) {
                val resp = f.get()!!
                assertEquals(200, resp.statusCode)
                assertEquals("MISS", resp.headers["X-Pokedex-Cache"])
                assertEquals("audio/mpeg", resp.mimeType)
                assertEquals("audio/mpeg", resp.headers["Content-Type"])
                assertEquals("bytes", resp.headers["Accept-Ranges"])
                assertArrayEquals(fakeMp3Cry, resp.bodyStream.readBytes())
            }
            assertEquals("并发请求应合并为 1 次上游回源", 1, fetchCounter.get())
        } finally {
            pool.shutdownNow()
        }

        // 2. 第 2 次请求应命中第 2 级 LRU 缓存（HIT），验证 Range: bytes=0- 和 bytes=10-49 与 416
        val hitFullRange = handler.handle(
            "GET",
            "/api/media/audio/25/cry-latest",
            "pikachu",
            mapOf("range" to "bytes=0-"),
        )!!
        assertEquals(206, hitFullRange.statusCode)
        assertEquals("HIT", hitFullRange.headers["X-Pokedex-Cache"])
        assertEquals("bytes 0-255/256", hitFullRange.headers["Content-Range"])
        assertEquals("256", hitFullRange.headers["Content-Length"])
        assertArrayEquals(fakeMp3Cry, hitFullRange.bodyStream.readBytes())

        val hitSlice = handler.handle(
            "GET",
            "/api/media/audio/25/cry-latest",
            "pikachu",
            mapOf("Range" to "bytes=10-49"),
        )!!
        assertEquals(206, hitSlice.statusCode)
        assertEquals("bytes 10-49/256", hitSlice.headers["Content-Range"])
        assertEquals("40", hitSlice.headers["Content-Length"])
        assertArrayEquals(fakeMp3Cry.copyOfRange(10, 50), hitSlice.bodyStream.readBytes())

        val hit416 = handler.handle(
            "GET",
            "/api/media/audio/25/cry-latest",
            "pikachu",
            mapOf("Range" to "bytes=300-400"),
        )!!
        assertEquals(416, hit416.statusCode)
        assertEquals("bytes */256", hit416.headers["Content-Range"])

        // 3. HEAD 请求返回完整头与空 body；POST 返回 405；管理接口返回 404
        val headResp = handler.handle("HEAD", "/api/media/audio/25/cry-latest", null)!!
        assertEquals(200, headResp.statusCode)
        assertEquals("256", headResp.headers["Content-Length"])
        assertEquals(0, headResp.bodyStream.readBytes().size)

        val postResp = handler.handle("POST", "/api/media/audio/25/cry-latest", null)!!
        assertEquals(405, postResp.statusCode)

        val mgmtResp = handler.handle("GET", "/api/cache/stats", null)!!
        assertEquals(404, mgmtResp.statusCode)
        assertEquals("no-store", mgmtResp.headers["Cache-Control"])

        // 4. 导入测试小包后，第 1 级 PACK 优先于第 2 级 HIT，且 Cache-Control: no-cache
        val testPacksDir = System.getenv("POKEDEX_TEST_PACKS_DIR")
            ?.takeIf { it.isNotBlank() }
            ?.let(::File)
            ?: File(System.getProperty("user.home"), "work/test-packs")
        val miniZip = File(testPacksDir, "pokedex-mini-test-pack.zip")
        if (miniZip.isFile) {
            FileChannel.open(miniZip.toPath(), StandardOpenOption.READ).use { ch ->
                MediaPackImporter.importFromChannel(ch, miniZip.name, null, store)
            }
            val packResp = handler.handle(
                "GET",
                "/api/media/audio/25/cry-latest",
                "pikachu",
                mapOf("Range" to "bytes=0-127"),
            )!!
            assertEquals(206, packResp.statusCode)
            assertEquals("PACK", packResp.headers["X-Pokedex-Cache"])
            assertEquals("no-cache", packResp.headers["Cache-Control"])
            assertEquals("audio/mpeg", packResp.headers["Content-Type"])
            assertEquals(128, packResp.bodyStream.readBytes().size)
        }
    }

    @Test
    fun locationManifestLookup52PokeRefererAndMagicMimeHandling() {
        val store = MediaPackStore(tempFolder.newFolder("loc-pack"), delayedCleanupMs = 0L)
        val cache = OnlineMediaCache(tempFolder.newFolder("loc-cache"), maxBytes = 10_000_000L, flushDelayMs = 0L)

        val locManifestFile = tempFolder.newFile("location-media-manifest.json")
        locManifestFile.writeText(
            """
            {
              "version": 1,
              "allowedHosts": ["media.52poke.com"],
              "location-map": {
                "kanto-gen1": {
                  "urls": ["https://media.52poke.com/wiki/kanto-gen1.gif"],
                  "ext": "gif"
                },
                "paldea-apng": {
                  "urls": ["https://media.52poke.com/wiki/paldea-apng.png"],
                  "ext": "png"
                }
              },
              "location-scene": {
                "vermilion-city": {
                  "urls": ["https://media.52poke.com/wiki/vermilion-city.png"],
                  "ext": "webp"
                }
              }
            }
            """.trimIndent(),
        )
        val missingManifestFile = File(tempFolder.root, "not-exists-manifest.json")
        val manifestRepo = AssetManifestRepository.fromFiles(missingManifestFile, locManifestFile)

        assertNotNull(manifestRepo.resolve("location-map", "kanto-gen1"))
        assertNotNull(manifestRepo.resolve("location-map", "paldea-apng"))
        assertNotNull(manifestRepo.resolve("location-scene", "vermilion-city"))
        assertNull(manifestRepo.resolve("location-scene", "missing-scene"))

        val fakeGif = ByteArray(128) { 0x47 }.apply {
            "GIF89a".toByteArray().copyInto(this, 0)
        }
        val fakeApng = ByteArray(128) { 0x10 }.apply {
            byteArrayOf(0x89.toByte(), 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A).copyInto(this, 0)
            byteArrayOf(0x00, 0x00, 0x00, 0x08).copyInto(this, 8)
            "acTL".toByteArray().copyInto(this, 12)
        }
        val fakeWebp = ByteArray(128) { 0x57 }.apply {
            "RIFF".toByteArray().copyInto(this, 0)
            "WEBP".toByteArray().copyInto(this, 8)
        }

        val recordedReferers = mutableListOf<String?>()
        val handler = MediaRequestHandler(
            mediaPackStore = store,
            onlineMediaCache = cache,
            assetManifestRepository = manifestRepo,
            upstreamClient = UpstreamHttpClient { uri, headers, _, _ ->
                recordedReferers.add(headers["Referer"])
                when {
                    uri.path.endsWith("kanto-gen1.gif") ->
                        UpstreamFetchResponse(200, "image/gif", fakeGif)
                    uri.path.endsWith("paldea-apng.png") ->
                        UpstreamFetchResponse(200, "image/png", fakeApng)
                    uri.path.endsWith("vermilion-city.png") ->
                        UpstreamFetchResponse(200, "image/png", fakeWebp) // CDN 返回 webp 魔数
                    else -> UpstreamFetchResponse(404, "text/plain", null)
                }
            },
        )

        val gifResp = handler.handle("GET", "/api/media/location-map/kanto-gen1", null)!!
        assertEquals(200, gifResp.statusCode)
        assertEquals("MISS", gifResp.headers["X-Pokedex-Cache"])
        assertEquals("image/gif", gifResp.mimeType)
        assertArrayEquals(fakeGif, gifResp.bodyStream.readBytes())

        val apngResp = handler.handle("GET", "/api/media/location-map/paldea-apng", null)!!
        assertEquals(200, apngResp.statusCode)
        assertEquals("MISS", apngResp.headers["X-Pokedex-Cache"])
        assertEquals("image/png", apngResp.mimeType)
        assertArrayEquals(fakeApng, apngResp.bodyStream.readBytes())

        val sceneResp = handler.handle("GET", "/api/media/location-scene/vermilion-city", null)!!
        assertEquals(200, sceneResp.statusCode)
        assertEquals("MISS", sceneResp.headers["X-Pokedex-Cache"])
        assertEquals("image/webp", sceneResp.mimeType)
        assertArrayEquals(fakeWebp, sceneResp.bodyStream.readBytes())

        assertEquals(
            listOf("https://wiki.52poke.com/", "https://wiki.52poke.com/", "https://wiki.52poke.com/"),
            recordedReferers,
        )

        // 二次请求命中 LRU 缓存 HIT
        val gifHit = handler.handle("GET", "/api/media/location-map/kanto-gen1", null)!!
        assertEquals(200, gifHit.statusCode)
        assertEquals("HIT", gifHit.headers["X-Pokedex-Cache"])
        assertEquals(3, recordedReferers.size)

        // 未登记地区资源安全返回 404
        val missResp = handler.handle("GET", "/api/media/location-scene/missing-scene", null)!!
        assertEquals(404, missResp.statusCode)
    }
}

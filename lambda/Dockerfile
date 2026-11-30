# syntax=docker/dockerfile:1
# Glimpse Lambda image. Build from the repository root:
#   docker build -f lambda/Dockerfile -t glimpse-lambda .
# The function runs `glimpse.execution.execute_local` inside the Lambda micro-VM;
# see docs/deploy.md for pushing to ECR and creating the function.

FROM --platform=linux/amd64 public.ecr.aws/lambda/python:3.12

ARG GO_VERSION=1.25.3
ARG NODE_VERSION=22.20.0
ARG KOTLIN_VERSION=2.2.20
ARG RUST_VERSION=1.91.0

RUN dnf install -y gcc gcc-c++ make tar gzip xz unzip java-17-amazon-corretto-devel \
 && dnf clean all

# --- Node.js ------------------------------------------------------------------
RUN set -eux; \
    curl -fsSL "https://nodejs.org/dist/v${NODE_VERSION}/node-v${NODE_VERSION}-linux-x64.tar.xz" \
      -o /tmp/node.tar.xz; \
    tar -xJf /tmp/node.tar.xz -C /usr/local --strip-components=1 \
      --exclude='*/share' --exclude='*/include' --exclude='*/lib/node_modules' \
      --exclude='*/bin/npm' --exclude='*/bin/npx' --exclude='*/bin/corepack'; \
    rm /tmp/node.tar.xz; \
    node --version

# --- Go -----------------------------------------------------------------------
RUN set -eux; \
    curl -fsSL "https://go.dev/dl/go${GO_VERSION}.linux-amd64.tar.gz" | tar -xz -C /usr/local; \
    /usr/local/go/bin/go version

# --- Kotlin -------------------------------------------------------------------
RUN set -eux; \
    curl -fsSL "https://github.com/JetBrains/kotlin/releases/download/v${KOTLIN_VERSION}/kotlin-compiler-${KOTLIN_VERSION}.zip" \
      -o /tmp/kotlin.zip; \
    unzip -q /tmp/kotlin.zip -d /opt; \
    rm /tmp/kotlin.zip

# --- Rust ---------------------------------------------------------------------
ENV RUSTUP_HOME=/opt/rustup \
    CARGO_HOME=/opt/cargo
RUN set -eux; \
    curl -fsSL "https://static.rust-lang.org/rustup/dist/x86_64-unknown-linux-gnu/rustup-init" \
      -o /tmp/rustup-init; \
    chmod +x /tmp/rustup-init; \
    /tmp/rustup-init -y --profile minimal --default-toolchain "${RUST_VERSION}" --no-modify-path; \
    rm /tmp/rustup-init; \
    ln -s "/opt/rustup/toolchains/${RUST_VERSION}-x86_64-unknown-linux-gnu" /opt/rust; \
    chmod -R a+rX /opt/rustup /opt/cargo

ENV PATH="/opt/rust/bin:/usr/local/go/bin:/opt/kotlinc/bin:${PATH}" \
    LANG=C.UTF-8 \
    LC_ALL=C.UTF-8

RUN kotlinc -version && rustc --version

# --- Pre-built JVM Dynamic CDS archives (javac + K2JVMCompiler) -----------------
RUN <<'SH'
set -eux
mkdir -p /tmp/cds
cat <<'EOF' > /tmp/cds/Warmup.java
import java.io.*;
import java.util.*;
import java.util.regex.*;
import java.util.stream.*;

public class Warmup {
    record Pair<A, B>(A first, B second) {}
    public static void main(String[] args) throws Exception {
        var list = List.of(1, 2, 3).stream()
            .filter(n -> n > 0)
            .map(n -> new Pair<>(n, switch (n) { case 1 -> "a"; default -> "b"; }))
            .collect(Collectors.toList());
        var m = Pattern.compile("\\d+").matcher(list.toString());
        System.out.println(m.find() ? m.group() : new Scanner(System.in).hasNextLine());
    }
}
EOF
javac -J-XX:-UsePerfData -J-XX:+UseSerialGC -J-XX:TieredStopAtLevel=1 -J-Xmx256m \
  -J-XX:ArchiveClassesAtExit=/opt/javac.jsa -proc:none -d /tmp/cds /tmp/cds/Warmup.java
javac -J-XX:-UsePerfData -J-XX:+UseSerialGC -J-XX:TieredStopAtLevel=1 -J-Xmx256m \
  -J-Xshare:on -J-XX:SharedArchiveFile=/opt/javac.jsa -proc:none -d /tmp/cds /tmp/cds/Warmup.java
cat <<'EOF' > /tmp/cds/warmup.kt
import kotlin.math.max

data class PairItem<T>(val key: String, val value: T)
sealed interface Outcome {
    data class Ok(val sum: Int) : Outcome
    object Empty : Outcome
}

fun main() {
    val name = readLine()?.trim().takeUnless { it.isNullOrEmpty() } ?: "world"
    val items = listOf(PairItem("a", 1), PairItem("b", 2))
        .filter { it.value > 0 }
        .map { it.copy(value = max(it.value, 1) * 2) }
    val out: Outcome = if (items.isEmpty()) Outcome.Empty else Outcome.Ok(items.sumOf { it.value })
    val label = when (out) {
        is Outcome.Ok -> Regex("\\d+").find(out.sum.toString())?.value ?: "0"
        Outcome.Empty -> "none"
    }
    println("hello, $name $label ${KotlinVersion.CURRENT}")
}
EOF
java -XX:-UsePerfData -XX:+UseSerialGC -XX:TieredStopAtLevel=1 -Xmx1024m -Xss2m \
  -Xlog:cds=off -XX:ArchiveClassesAtExit=/opt/kotlinc.jsa \
  -cp /opt/kotlinc/lib/kotlin-compiler.jar org.jetbrains.kotlin.cli.jvm.K2JVMCompiler \
  -nowarn -no-reflect -d /tmp/cds/warmup.jar /tmp/cds/warmup.kt
java -XX:-UsePerfData -XX:+UseSerialGC -XX:TieredStopAtLevel=1 -Xmx384m -Xss2m \
  -Xshare:on -XX:SharedArchiveFile=/opt/kotlinc.jsa \
  -cp /opt/kotlinc/lib/kotlin-compiler.jar org.jetbrains.kotlin.cli.jvm.K2JVMCompiler \
  -nowarn -no-reflect -d /tmp/cds/verify.jar /tmp/cds/warmup.kt
chmod a+r /opt/javac.jsa /opt/kotlinc.jsa
rm -rf /tmp/cds
SH

# --- Python libraries available to user code ---------------------------------
COPY sandbox/requirements.txt /tmp/requirements.txt
RUN pip install --no-cache-dir -r /tmp/requirements.txt && rm /tmp/requirements.txt

# --- Pre-warm the Go build cache (the Lambda filesystem is read-only except /tmp)
ENV GOCACHE=/opt/gocache
RUN set -eux; \
    mkdir -p /opt/gocache; \
    CGO_ENABLED=0 HOME=/tmp GOPATH=/tmp/go go build std; \
    rm -rf /tmp/go; \
    chmod -R a+rX /opt/gocache

# Go "trims" its cache once a day and aborts the build if it cannot rewrite
# GOCACHE/trim.txt -- fatal on a read-only cache 24 h after the image was built. Point
# the file at the writable scratch dir instead; the trim itself is a no-op on a
# read-only tree (removals fail silently) and the cache hits keep working.
RUN rm -f /opt/gocache/trim.txt && ln -s /tmp/glimpse-gocache-trim.txt /opt/gocache/trim.txt

# --- Function code (stdlib only: no third-party packages needed) --------------
COPY glimpse ${LAMBDA_TASK_ROOT}/glimpse
COPY lambda_handler.py ${LAMBDA_TASK_ROOT}/

CMD ["lambda_handler.handler"]

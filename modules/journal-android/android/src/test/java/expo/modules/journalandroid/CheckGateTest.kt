package expo.modules.journalandroid

import java.util.concurrent.Executor
import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

/** Holds each task until the test runs it, like a worker thread stuck on a slow request. */
private class HeldExecutor : Executor {
  val held = mutableListOf<Runnable>()

  override fun execute(command: Runnable) {
    held.add(command)
  }

  fun runNext() = held.removeAt(0).run()
}

class CheckGateTest {
  @Test
  fun skipsAPollWhileACheckIsInFlightThenRunsTheNextOne() {
    val executor = HeldExecutor()
    val gate = CheckGate(executor)
    var checks = 0

    assertTrue(gate.submit { checks++ })
    assertFalse(gate.submit { checks++ })
    assertEquals(1, executor.held.size)

    executor.runNext()
    assertTrue(gate.submit { checks++ })
    executor.runNext()

    assertEquals(2, checks)
  }

  @Test
  fun aFailedCheckStillLetsTheNextPollRun() {
    val executor = HeldExecutor()
    val gate = CheckGate(executor)
    gate.submit { throw IllegalStateException("offline") }

    runCatching { executor.runNext() }

    assertTrue(gate.submit {})
  }
}

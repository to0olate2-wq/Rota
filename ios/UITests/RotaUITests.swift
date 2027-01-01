import XCTest

/// Uses the real app with real taps: answers typed, rota made, files offered, everything still there after a restart.
final class RotaUITests: XCTestCase {
    private let app = XCUIApplication()

    override func setUp() {
        continueAfterFailure = false
        XCUIDevice.shared.orientation = .portrait
    }

    override func tearDown() {
        if let run = testRun, !run.hasSucceeded { shot("FAILED-" + name.filter { $0.isLetter || $0.isNumber }) }
    }

    private func open(_ state: String?) {
        app.launchEnvironment = state.map { ["ROTA_STATE": $0] } ?? [:]
        app.launch()
    }

    private func pharmacy() throws -> String {
        let url = try XCTUnwrap(Bundle(for: Self.self).url(forResource: "pharmacy", withExtension: "json"))
        return try String(contentsOf: url, encoding: .utf8)
    }

    private func text(_ part: String) -> XCUIElement {
        app.webViews.staticTexts.matching(NSPredicate(format: "label CONTAINS %@", part)).firstMatch
    }

    private func button(_ name: String) -> XCUIElement { app.webViews.buttons[name].firstMatch }

    private func wait(_ e: XCUIElement, _ seconds: Double = 30, _ note: String = "", line: UInt = #line) {
        XCTAssertTrue(e.waitForExistence(timeout: seconds), "not found: \(note) \(e)", line: line)
    }

    private func shot(_ name: String) {
        let a = XCTAttachment(screenshot: XCUIScreen.main.screenshot())
        a.name = name
        a.lifetime = .keepAlways
        add(a)
    }

    func test1_answersTypedByHand() {
        open("")
        wait(text("How many people are on the team"), 60)
        shot("1-start")
        button("Next").tap()
        wait(text("Enter how many people"), 5, "a required answer is asked for")

        let count = app.webViews.textFields["Number of people"].firstMatch
        wait(count)
        count.tap()
        XCTAssertTrue(app.keyboards.firstMatch.waitForExistence(timeout: 20), "no keyboard")
        Thread.sleep(forTimeInterval: 1) // a person cannot type before the keyboard has settled either
        count.typeText("4")
        wait(app.webViews.textFields["Name of person 4"].firstMatch, 10, "four people after typing 4")
        let next = button("Next")
        shot("2-keyboard")
        XCTAssertTrue(next.isHittable, "the keyboard hides Next")
        XCTAssertLessThanOrEqual(next.frame.maxY, app.keyboards.firstMatch.frame.minY + 1, "the keyboard covers Next")
        XCTAssertLessThanOrEqual(next.frame.maxX, app.frame.maxX + 1, "the page zoomed in")
        button("One more").tap()
        wait(app.webViews.textFields["Name of person 5"].firstMatch, 10, "fifth person")
        next.tap()
        wait(text("Which shifts do you run"))
        shot("3-shifts")

        // swiping from the left edge goes back a step
        let edge = app.coordinate(withNormalizedOffset: CGVector(dx: 0, dy: 0.45))
        edge.press(forDuration: 0.05, thenDragTo: app.coordinate(withNormalizedOffset: CGVector(dx: 0.7, dy: 0.45)))
        wait(text("How many people are on the team"), 10, "back by swipe")
    }

    func test2_makesKeepsAndSharesARota() throws {
        open(try pharmacy())
        wait(button("Make the rota"), 60)
        shot("4-month")
        let from = Date()
        button("Make the rota").tap()
        wait(text("All must rules are met"), 90, "rota")
        print("ROTA-TIME made in \(Int(Date().timeIntervalSince(from) * 1000)) ms")
        shot("5-rota")

        let cell = app.webViews.buttons.matching(NSPredicate(format: "label BEGINSWITH 'Staff 3, day 3,'")).firstMatch
        wait(cell)
        cell.tap()
        wait(button("Cancel"), 10, "choices for one day")
        shot("6-day")
        button("Cancel").tap()

        for kind in ["Excel", "PDF", "Image"] {
            wait(button(kind))
            button(kind).tap()
            wait(button("Send"), 60, "\(kind) file")
            button("Send").tap()
            let sheet = app.otherElements["ActivityListView"].firstMatch
            wait(sheet, 30, "share sheet for \(kind)")
            if kind == "Excel" { Thread.sleep(forTimeInterval: 2); shot("7-send") }
            // "Copy" takes the file and closes the sheet, which proves the file really reached iOS
            let copy = app.descendants(matching: .any).matching(NSPredicate(format: "label == 'Copy'")).allElementsBoundByIndex.first { $0.isHittable }
            try XCTUnwrap(copy, "no Copy in the share sheet").tap()
            let closed = sheet.waitForNonExistence(timeout: 20)
            if !closed { shot("sheet-stuck-\(kind)"); print(app.debugDescription) }
            XCTAssertTrue(closed, "share sheet stays open")
        }

        XCUIDevice.shared.orientation = .landscapeLeft
        Thread.sleep(forTimeInterval: 2)
        shot("8-landscape")
        XCUIDevice.shared.orientation = .portrait

        app.terminate()
        open(nil)
        wait(text("All must rules are met"), 60, "rota after a restart")
        shot("9-restart")
    }

    func test3_savesToFiles() throws {
        open(try pharmacy())
        wait(button("Make the rota"), 60)
        button("Setup").tap()
        wait(button("Save backup"))
        button("Save backup").tap()
        wait(button("Save to device"), 20)
        button("Save to device").tap()
        // the system's own "save where" screen, with our file name in it
        let name = app.descendants(matching: .any).matching(NSPredicate(format: "label CONTAINS 'Rota backup' OR value CONTAINS 'Rota backup'")).firstMatch
        let save = app.buttons["Save"].firstMatch
        let ready = save.waitForExistence(timeout: 60) || name.waitForExistence(timeout: 5)
        shot("10-files")
        XCTAssertTrue(ready, "the save screen never appeared")
        if save.exists, save.isHittable {
            save.tap()
            XCTAssertTrue(save.waitForNonExistence(timeout: 40), "the save screen stays open")
            // open it again: the file must now be there
            button("Save backup").tap()
            wait(button("Save to device"), 20)
            button("Save to device").tap()
            wait(save, 60, "save screen again")
            let files = app.cells.matching(NSPredicate(format: "label CONTAINS 'Rota backup'")).firstMatch
            let there = files.waitForExistence(timeout: 30)
            shot("11-saved")
            XCTAssertTrue(there, "the saved file is not in Files")
        }
    }
}
